using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using Newtonsoft.Json.Linq;
using Percy;

namespace MDPro3.Lessons
{
    // This session exclusively owns the global ocgcore callbacks until disposed.
    public sealed class LessonDuel : IDisposable
    {
        private static LessonDuel owner;
        private static long serial;
        private readonly string root, variant;
        private readonly LessonDocument document;
        private LessonResources resources;
        private LessonTracker tracker;
        private IntPtr duel, buffer;
        private JToken node, pendingSummon;
        private LessonPrompt prompt;
        private readonly List<Action> answers = new List<Action>();
        private readonly List<byte[]> responses = new List<byte[]>();
        private readonly Action<byte[]> receive;
        private byte[] currentPromptBytes;
        private readonly List<string> log = new List<string>();
        private readonly LessonView view = new LessonView();
        private int summons, turn, phase, chain;
        private string lastSummon = "";
        private bool opponentActivated, negated, chainEnded, added, opponentResolved, opponentDiscarded;
        private string lastActivation = "", lastMove = "", expectedAdd = "", interruptionCopy = "";
        private bool searchInterruption;
        private int interruptionLink;
        private readonly HashSet<string> expectedField = new HashSet<string>();
        private bool disposed;
        public LessonView View => view;

        public LessonDuel(string dataRoot, LessonDocument document, string variantId)
            : this(dataRoot, document, variantId, null) { }

        public LessonDuel(string dataRoot, LessonDocument document, string variantId, Action<byte[]> receive)
        {
            this.receive = receive;
            root = dataRoot ?? throw new ArgumentNullException(nameof(dataRoot));
            this.document = document ?? throw new ArgumentNullException(nameof(document));
            variant = variantId ?? throw new ArgumentNullException(nameof(variantId));
            if (owner != null) throw new InvalidOperationException("Another lesson duel is active.");
            owner = this;
            try { resources = new LessonResources(root); buffer = Marshal.AllocHGlobal(262144); Restart(); }
            catch { Dispose(); throw; }
        }

        public void Restart()
        {
            if (disposed) throw new ObjectDisposedException(nameof(LessonDuel));
            if (duel != IntPtr.Zero) { Dll.end_duel(duel); duel = IntPtr.Zero; }
            resources.Register(); resources.ThrowIfFailed();
            var setup = document.Data["setup"];
            if ((string)setup["first"] != "player" || (string)setup["draw_direction"] != "first") throw new InvalidDataException("Unsupported lesson setup");
            var selected = document.Data["graph"]["variants"].SingleOrDefault(x => (string)x["id"] == variant) ?? throw new InvalidDataException("Unknown variant");
            if (selected["setup"] != null && selected["setup"].Type != JTokenType.Null) throw new InvalidDataException("Variant setup unsupported");
            node = document.Data["graph"]["nodes"].Single(x => (string)x["id"] == (string)selected["root"]);
            var visited = new HashSet<string>(); JToken check = node;
            while (check != null)
            {
                string id = (string)check["id"], actor = (string)check["actor"], action = (string)check["action"];
                if (!visited.Add(id) || check["unresolved"] != null && check["unresolved"].Type != JTokenType.Null) throw new InvalidDataException("Unsupported or cyclic lesson path");
                if (action == "summon") { if (actor != "player" || ((string)check["effect"] != "normal" && (string)check["effect"] != "special") || (string)check["position"] != "faceup_attack" || (string)check["placement"] != "any") throw new InvalidDataException("Unsupported summon specification"); }
                else if (actor == "opponent" && (action == "activate" || action == "pass")) { var t = check["timing"]; if (t == null || !new[] { "summon", "activate", "move" }.Contains((string)t["event"]) || (string)t["phase"] != "main1" || (int?)t["turn"] != 1 || !new[] { 0, 1 }.Contains((int?)t["chain"] ?? -1) || t["after"] == null) throw new InvalidDataException("Unsupported opponent timing"); }
                else if (actor != "player" || (action != "activate" && action != "select")) throw new InvalidDataException("Unsupported lesson action");
                var links = document.Data["graph"]["edges"].Where(x => (string)x["source"] == id && x["variants"].Any(v => (string)v == variant)).ToArray();
                if (links.Length > 1) throw new InvalidDataException("Ambiguous lesson path");
                check = links.Length == 0 ? null : document.Data["graph"]["nodes"].Single(x => (string)x["id"] == (string)links[0]["target"]);
            }
            pendingSummon = null; summons = turn = phase = chain = 0; lastSummon = ""; opponentActivated = negated = chainEnded = added = opponentResolved = opponentDiscarded = false; lastActivation = lastMove = expectedAdd = interruptionCopy = ""; searchInterruption = false; interruptionLink = 0; expectedField.Clear(); prompt = null; answers.Clear(); log.Clear();
            view.Held = view.Complete = false; view.Error = view.Status = view.Prompt = view.Hint = ""; view.Choices = Array.Empty<string>();
            tracker = new LessonTracker(document);
            duel = Dll.create_duel((uint)setup["seed"]); if (duel == IntPtr.Zero) throw new InvalidOperationException("Could not create duel");
            for (int seat = 0; seat < 2; seat++)
            {
                var data = setup[seat == 0 ? "player" : "opponent"];
                Dll.set_player_info(duel, seat, (int)data["lp"], 0, (int)setup["draw_count"]);
                var main = data["main"].ToDictionary(x => (string)x["id"]);
                var opening = new HashSet<string>();
                foreach (JToken copy in data["opening"]) { string id = (string)copy; opening.Add(id); Dll.new_card(duel, (uint)main[id]["passcode"], (byte)seat, (byte)seat, 2, 0, 8); }
                foreach (JToken copy in data["main"].Reverse()) if (!opening.Contains((string)copy["id"])) Dll.new_card(duel, (uint)copy["passcode"], (byte)seat, (byte)seat, 1, 0, 8);
                foreach (JToken copy in data["extra"]) Dll.new_card(duel, (uint)copy["passcode"], (byte)seat, (byte)seat, 64, 0, 8);
            }
            resources.ThrowIfFailed(); view.PlayerLP = (int)setup["player"]["lp"]; view.OpponentLP = (int)setup["opponent"]["lp"];
            Dll.start_duel(duel, 0); resources.ThrowIfFailed();
            if (receive != null) LessonFieldPackets.Start(duel, receive);
            Pump();
        }

        private void Advance()
        {
            string id = (string)node["id"];
            var edges = document.Data["graph"]["edges"].Where(x => (string)x["source"] == id && x["variants"].Any(v => (string)v == variant)).ToArray();
            if (edges.Length > 1) throw new InvalidDataException("Ambiguous lesson continuation");
            node = edges.Length == 0 ? null : document.Data["graph"]["nodes"].Single(x => (string)x["id"] == (string)edges[0]["target"]);
        }

        private void Submit(int response) { UnityEngine.Debug.Log("Lesson: submitting integer " + response); Dll.set_responsei(duel, unchecked((uint)response)); resources.ThrowIfFailed(); }
        private void Submit(byte[] response)
        {
            UnityEngine.Debug.Log("Lesson: submitting bytes " + BitConverter.ToString(response)); if (response.Length > 512) throw new InvalidDataException("Response too large");
            byte[] padded = new byte[512]; Array.Copy(response, padded, response.Length); Marshal.Copy(padded, 0, buffer, padded.Length); Dll.set_responseb(duel, buffer); resources.ThrowIfFailed();
        }
        private void Record(string message) { log.Add(message); UnityEngine.Debug.Log("Lesson: " + message); }
        private void Refresh()
        {
            view.Cards = tracker.VisibleCards(); foreach (var card in view.Cards) card.Name = resources.Name(card.Passcode);
            view.OpponentHandCount = tracker.OpponentHandCount; view.Log = log.ToArray();
        }
        private void HoldOrSubmit(bool matches, Action submit)
        {
            if (!matches) { view.Held = true; view.Status = "That legal choice differs from this lesson. Try again."; return; }
            submit(); prompt = null; answers.Clear(); view.Choices = Array.Empty<string>(); view.PromptId = ++serial; Pump();
        }
        public void Choose(long promptId, int index)
        {
            if (disposed || view.Held || view.Complete || view.Error != "" || prompt == null || promptId != view.PromptId || index < 0 || index >= answers.Count) return;
            try { answers[index](); } catch (Exception ex) { Fail(ex); }
        }
        public void Respond(byte[] bytes)
        {
            if (bytes == null || bytes.Length > 512 || disposed || view.Held || view.Complete || view.Error != "" || prompt == null) return;
            for (int i = 0; i < responses.Count; i++)
            {
                byte[] expected = responses[i];
                if (bytes.Length < expected.Length) continue;
                bool matches = true;
                for (int j = 0; j < bytes.Length; j++)
                    if (bytes[j] != (j < expected.Length ? expected[j] : (byte)0)) { matches = false; break; }
                if (matches) { Choose(view.PromptId, i); return; }
            }
            view.Held = true; view.Status = "That choice differs from this lesson. Try again.";
        }
        public void RetryField()
        {
            bool held = view.Held;
            Retry();
            if (held && !view.Held && currentPromptBytes != null) receive?.Invoke((byte[])currentPromptBytes.Clone());
        }
        public void Retry() { if (!disposed && view.Held) { view.Held = false; view.Status = ""; view.PromptId = ++serial; } }
        private void Fail(Exception ex) { view.Error = ex.Message; view.Prompt = "Lesson stopped"; answers.Clear(); view.Choices = Array.Empty<string>(); view.PromptId = ++serial; }
        private void Present(string title, List<string> labels)
        {
            view.Prompt = title; view.Hint = node == null ? "" : (string)node["note"] ?? ""; view.Choices = labels.ToArray(); view.PromptId = ++serial; Refresh();
            receive?.Invoke((byte[])currentPromptBytes.Clone());
        }
        private void Pump()
        {
            try
            {
                int emptyResults = 0;
                for (int work = 0; work < 2000; work++)
                {
                    uint result = unchecked((uint)Dll.process(duel)); int length = Dll.get_message(duel, buffer); resources.ThrowIfFailed();
                    if (length == 0 && ++emptyResults <= 9) continue;
                    if (length > 0) emptyResults = 0;
                    if (length <= 0 || length > 262144) throw new InvalidDataException("Invalid native message length: " + length + " result " + result);
                    byte[] bytes = new byte[length]; Marshal.Copy(buffer, bytes, 0, length);
                    if ((result & 0x10000000) != 0)
                    {
                        prompt = PromptCodec.Decode(bytes); currentPromptBytes = bytes; answers.Clear(); responses.Clear();
                        var labels = new List<string>();
                        if (prompt.Message == 11)
                        {
                            if (node == null) { if (opponentActivated && (!chainEnded || (interruptionLink > 0 ? !opponentResolved || !opponentDiscarded || (searchInterruption ? !negated || added : !added) : !negated))) throw new InvalidDataException("Expected interruption outcome did not resolve"); var actual = new HashSet<string>(tracker.VisibleCards().Where(c => c.Seat == 0 && c.Zone == "monster").Select(c => tracker.Find(c.Seat, 4, c.Sequence))); if (!actual.SetEquals(expectedField)) throw new InvalidDataException("Final field differs from the lesson"); Record("Stable final field verified"); view.Complete = true; view.Prompt = "Practice complete"; view.Choices = Array.Empty<string>(); view.PromptId = ++serial; Refresh(); return; }
                            if (pendingSummon != null || (string)node["actor"] != "player" || !new[] { "summon", "activate" }.Contains((string)node["action"])) throw new InvalidDataException("Expected lesson action was not offered");
                            foreach (var option in prompt.Options)
                            {
                                var choice = option; int kind = choice.Value & 0xffff;
                                string name = choice.Code == 0 ? (kind == 6 ? "Battle Phase" : "End Phase") : resources.Name(choice.Code);
                                labels.Add((kind == 0 ? "Normal Summon " : kind == 1 ? "Special Summon " : kind == 5 ? "Activate " : "Choose ") + name + (choice.Code == 0 ? "" : " (" + (choice.Location == 2 ? "hand" : choice.Location == 64 ? "extra" : "zone") + " #" + (choice.Sequence + 1) + ")"));
                                string id = choice.Code == 0 ? "" : tracker.Find(choice.Controller, choice.Location, choice.Sequence);
                                bool activate = (string)node["action"] == "activate";
                                bool match = id == (string)node["copy"] && (activate ? kind == 5 && (long)choice.Description == (long)choice.Code * 16 : (string)node["effect"] == "normal" ? kind == 0 : (string)node["effect"] == "special" && kind == 1);
                                responses.Add(BitConverter.GetBytes(PromptCodec.IdleResponse(prompt, choice)));
                                answers.Add(() => HoldOrSubmit(match, () => { if (activate) { lastActivation = (string)node["id"]; expectedAdd = (string)((JArray)node["targets"] ?? new JArray()).FirstOrDefault() ?? ""; Advance(); } else pendingSummon = node; Submit(PromptCodec.IdleResponse(prompt, choice)); }));
                            }
                            if (labels.Count == 0) throw new InvalidDataException("No legal lesson choices"); Present("Choose an action", labels); return;
                        }
                        if (prompt.Message == 16)
                        {
                            if (prompt.Player == 1)
                            {
                                var timing = node?["timing"]; bool due = node != null && (string)node["actor"] == "opponent" && timing != null && ((string)timing["event"] == "summon" ? (int?)timing["occurrence"] == summons && (string)timing["after"] == lastSummon : (string)timing["event"] == "activate" ? (string)timing["after"] == lastActivation : (string)timing["event"] == "move" && added && (string)timing["after"] == lastMove) && (int?)timing["turn"] == turn && (string)timing["phase"] == "main1" && phase == 4 && (int?)timing["chain"] == chain;
                                if (!due) { if (node != null && (string)node["actor"] == "opponent" && timing != null && (string)timing["event"] == "summon" && summons > (int)timing["occurrence"]) throw new InvalidDataException("Missed authored opponent window"); Submit(PromptCodec.ChainResponse(prompt, null)); continue; }
                                if ((string)node["action"] == "pass")
                                {
                                    var choices = (JArray)node["choices"];
                                    if (choices == null || choices.Count != 1 || (string)node["effect"] != "hand effect") throw new InvalidDataException("Pass requires an authored effect window");
                                    bool offered = prompt.Options.Any(x => tracker.Find(x.Controller, x.Location, x.Sequence) == (string)choices[0] && (long)x.Description == (long)x.Code * 16);
                                    if (!offered) { Submit(PromptCodec.ChainResponse(prompt, null)); continue; }
                                    Submit(PromptCodec.ChainResponse(prompt, null)); Record("Opponent passed the authored response window"); Advance(); continue;
                                }
                                if ((string)node["effect"] != "hand effect") throw new InvalidDataException("Unsupported opponent effect");
                                var option = prompt.Options.SingleOrDefault(x => tracker.Find(x.Controller, x.Location, x.Sequence) == (string)node["copy"] && ((long)x.Description == (long)x.Code * 16 || x.Description == 0));
                                if (option == null) { Submit(PromptCodec.ChainResponse(prompt, null)); continue; }
                                if ((string)timing["event"] != "summon") { searchInterruption = (string)timing["event"] == "activate"; interruptionLink = chain + 1; interruptionCopy = (string)node["copy"]; }
                                Submit(PromptCodec.ChainResponse(prompt, option)); opponentActivated = true; chainEnded = false; Record("Opponent activated " + resources.Name(option.Code)); Advance(); continue;
                            }
                            bool expected = node != null && (string)node["actor"] == "player" && (string)node["action"] == "activate" && (string)node["effect"] == "negate activation";
                            if (!expected) { Submit(PromptCodec.ChainResponse(prompt, null)); continue; }
                            foreach (var option in prompt.Options)
                            {
                                var choice = option; string id = tracker.Find(choice.Controller, choice.Location, choice.Sequence);
                                labels.Add("Activate " + resources.Name(choice.Code));
                                responses.Add(BitConverter.GetBytes(PromptCodec.ChainResponse(prompt, choice)));
                                answers.Add(() => HoldOrSubmit(id == (string)node["copy"] && (string)node["effect"] == "negate activation" && (long)choice.Description == (long)choice.Code * 16, () => { Submit(PromptCodec.ChainResponse(prompt, choice)); Record("Activated " + resources.Name(choice.Code)); foreach (JToken cost in (JArray)node["costs"] ?? new JArray()) expectedField.Remove((string)cost); Advance(); }));
                            }
                            if (!prompt.Options.Any(x => x.Forced)) { labels.Add("Pass"); responses.Add(BitConverter.GetBytes(-1)); answers.Add(() => HoldOrSubmit(false, () => Submit(-1))); }
                            if (labels.Count == 0) { Submit(-1); continue; }
                            Present("Respond to the chain", labels); return;
                        }
                        if (prompt.Message == 18)
                        {
                            for (int seat = 0; seat < 2; seat++) for (int seq = 0; seq < 7; seq++)
                            {
                                int s = seat, z = seq; if (((uint)prompt.Mask & (1u << (s * 16 + z))) == 0) continue;
                                labels.Add((s == 0 ? "Your" : "Opponent") + " monster zone " + (z + 1));
                                responses.Add(PromptCodec.PlaceResponse(prompt, s, 4, z));
                                answers.Add(() => HoldOrSubmit(s == 0, () => Submit(PromptCodec.PlaceResponse(prompt, s, 4, z))));
                            }
                            if (labels.Count == 0) throw new InvalidDataException("No supported placement");
                            Present("Choose a monster zone", labels); return;
                        }
                        if (prompt.Message == 19)
                        {
                            foreach (int pos in new[] { 1, 2, 4, 8 }) if ((prompt.Mask & pos) != 0)
                            {
                                int chosen = pos; labels.Add(pos == 1 ? "Face-up Attack" : pos == 4 ? "Face-up Defense" : pos == 2 ? "Face-down Attack" : "Face-down Defense");
                                responses.Add(BitConverter.GetBytes(PromptCodec.PositionResponse(prompt, chosen)));
                                answers.Add(() => HoldOrSubmit(chosen == 1, () => Submit(PromptCodec.PositionResponse(prompt, chosen))));
                            }
                            Present("Choose a position", labels); return;
                        }
                        if (prompt.Message == 15 || prompt.Message == 23)
                        {
                            if (pendingSummon == null && node != null && (string)node["action"] == "select" && prompt.Message == 15)
                            {
                                for (int i = 0; i < prompt.Options.Count; i++)
                                {
                                    int index = i; var option = prompt.Options[i]; string id = tracker.Find(option.Controller, option.Location, option.Sequence);
                                    labels.Add("Select " + resources.Name(option.Code)); responses.Add(PromptCodec.CardResponse(prompt, index));
                                    answers.Add(() => HoldOrSubmit(id == (string)node["copy"], () => { lastMove = (string)node["id"]; expectedAdd = (string)node["copy"]; Advance(); Submit(PromptCodec.CardResponse(prompt, index)); }));
                                }
                                Present("Choose a card", labels); return;
                            }
                            if (pendingSummon == null) throw new InvalidDataException("Unexpected card selection");
                            var materials = ((JArray)pendingSummon["materials"] ?? new JArray()).Select(x => (string)x).ToArray();
                            if (materials.Length == 0) throw new InvalidDataException("Lesson has no authored materials");
                            for (int i = 0; i < prompt.Options.Count; i++)
                            {
                                int index = i; var option = prompt.Options[i]; string id = tracker.Find(option.Controller, option.Location, option.Sequence);
                                labels.Add("Select " + resources.Name(option.Code) + " (zone " + (option.Sequence + 1) + ")");
                                bool matches = materials.Contains(id);
                                if (prompt.Message == 23) { var selected = new HashSet<string>(prompt.Mandatory.Select(m => tracker.Find(m.Controller, m.Location, m.Sequence))); selected.Add(id); int mandatoryLevel = prompt.Mandatory.Count == 1 ? prompt.Mandatory[0].Description : 0; int optionalLevel = option.Description; int[] a = { mandatoryLevel & 65535, (int)((uint)mandatoryLevel >> 16) }; int[] b = { optionalLevel & 65535, (int)((uint)optionalLevel >> 16) }; matches = prompt.Mask == 0 && prompt.Mandatory.Count == 1 && selected.SetEquals(materials) && a.Any(x => x > 0 && b.Any(y => y > 0 && x + y == prompt.Sum)); }
                                responses.Add(PromptCodec.CardResponse(prompt, index));
                                answers.Add(() => HoldOrSubmit(matches, () => Submit(PromptCodec.CardResponse(prompt, index))));
                            }
                            if (prompt.Message == 15 && labels.Count == 1 && materials.Contains(tracker.Find(prompt.Options[0].Controller, prompt.Options[0].Location, prompt.Options[0].Sequence))) { Submit(PromptCodec.CardResponse(prompt, 0)); continue; }
                            Present("Choose material", labels); return;
                        }
                        throw new InvalidDataException("Unsupported prompt " + prompt.Message);
                    }
                    for (int offset = 0; offset < bytes.Length;)
                    {
                        int msg = bytes[offset]; int size;
                        switch (msg)
                        {
                            case 1: throw new InvalidDataException("Core rejected the previous response");
                            case 2: size = 7; break;
                            case 31: if (offset + 4 > bytes.Length) throw new InvalidDataException("Truncated reveal"); size = 4 + bytes[offset+3] * 7; break;
                            case 33: if (offset + 3 > bytes.Length || bytes[offset+2] > 1) throw new InvalidDataException("Unsupported hand shuffle"); size = 3 + bytes[offset+2] * 4; break;
                            case 40: size = 2; turn++; break;
                            case 41: size = 3; if (offset + size > bytes.Length) throw new InvalidDataException("Truncated phase"); phase = bytes[offset+1] | (bytes[offset+2] << 8); break;
                            case 50:
                                size = 17; if (offset + size > bytes.Length) throw new InvalidDataException("Truncated move");
                                if (bytes[offset+5] == 0 && bytes[offset+6] == 1 && bytes[offset+9] == 0 && bytes[offset+10] == 2 && tracker.Find(0, 1, bytes[offset+7]) == expectedAdd) added = true;
                                if (bytes[offset+5] == 1 && bytes[offset+6] == 2 && bytes[offset+9] == 1 && bytes[offset+10] == 16 && tracker.Find(1, 2, bytes[offset+7]) == interruptionCopy) opponentDiscarded = true;
                                tracker.Move(bytes[offset+5], bytes[offset+6], bytes[offset+7], bytes[offset+9], bytes[offset+10], bytes[offset+11], bytes[offset+12]); break;
                            case 60: case 62: size = 9; break;
                            case 61: case 63:
                                size = 1; summons++; if (pendingSummon != null) { lastSummon = (string)pendingSummon["id"]; foreach (JToken material in (JArray)pendingSummon["materials"] ?? new JArray()) expectedField.Remove((string)material); expectedField.Add((string)pendingSummon["copy"]); Record("Summoned " + resources.Name((int)document.Data["setup"]["player"]["main"].Concat(document.Data["setup"]["player"]["extra"]).Single(x => (string)x["id"] == (string)pendingSummon["copy"])["passcode"])); Advance(); pendingSummon = null; } break;
                            case 70: size = 17; break;
                            case 71: size = 2; if (offset + size > bytes.Length) throw new InvalidDataException("Truncated chain"); chain = bytes[offset+1]; break;
                            case 72: size = 2; break;
                            case 73: size = 2; if (opponentActivated && bytes[offset+1] == interruptionLink) opponentResolved = true; break;
                            case 76: size = 2; if (opponentActivated && bytes[offset+1] == 1) negated = true; break;
                            case 75: size = 2; if (offset + size > bytes.Length) throw new InvalidDataException("Truncated negation"); if (opponentActivated && bytes[offset+1] == 1) { negated = true; Record("Opponent activation was negated"); } break;
                            case 74: size = 1; chain = 0; chainEnded = true; break;
                            default: throw new InvalidDataException("Unsupported native message " + msg);
                        }
                        if (offset + size > bytes.Length) throw new InvalidDataException("Truncated native message");
                        if (receive != null) LessonFieldPackets.Event(duel, receive, bytes, offset, size);
                        offset += size;
                    }
                }
                throw new InvalidDataException("Native processing limit exceeded");
            }
            catch (Exception ex) { Fail(ex); }
        }
        public void Dispose()
        {
            if (disposed) return; disposed = true;
            if (duel != IntPtr.Zero) { Dll.end_duel(duel); duel = IntPtr.Zero; }
            resources?.Dispose(); if (buffer != IntPtr.Zero) { Marshal.FreeHGlobal(buffer); buffer = IntPtr.Zero; }
            if (owner == this) owner = null;
        }
    }
}
