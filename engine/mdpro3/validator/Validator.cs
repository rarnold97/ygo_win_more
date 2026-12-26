using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using MDPro3.Lessons;
using Newtonsoft.Json.Linq;

class ValidationException : Exception
{
    public ValidationException(string message) : base(message) { }
}

class Validator
{
    static void Main()
    {
        var output = new StreamWriter(new FileStream("/dev/fd/3", FileMode.Open, FileAccess.Write)) { AutoFlush = true };
        string context = "";
        try
        {
            if (Environment.GetCommandLineArgs().Length != 1) throw new ValidationException("Arguments are not accepted");
            var input = Console.OpenStandardInput();
            var buffer = new MemoryStream();
            var chunk = new byte[8192];
            int n;
            while ((n = input.Read(chunk, 0, chunk.Length)) != 0)
            {
                if (buffer.Length + n > 1048576) throw new ValidationException("Lesson exceeds size limit");
                buffer.Write(chunk, 0, n);
            }
            var document = LessonDocument.Parse(buffer.ToArray());
            var graph = document.Data["graph"];
            var player = document.Data["setup"]["player"];
            var opponent = document.Data["setup"]["opponent"];
            var playerCards = player["main"].Concat(player["extra"]).ToDictionary(x => (string)x["id"], x => (long)x["passcode"]);
            var opponentCards = opponent["main"].Concat(opponent["extra"]).ToDictionary(x => (string)x["id"], x => (long)x["passcode"]);
            if (((JArray)graph["goals"]).Count != 0) throw new ValidationException("Goals cannot be verified");
            foreach (var node in graph["nodes"])
            {
                context = "Node " + (string)node["id"] + ": ";
                string action = (string)node["action"], actor = (string)node["actor"], effect = (string)node["effect"];
                string copy = (string)node["copy"];
                Dictionary<string, long> owned = actor == "player" ? playerCards : opponentCards;
                if (copy != null && !owned.ContainsKey(copy)) throw new ValidationException("Card does not belong to the acting player");
                if (node["from_zone"] != null && node["from_zone"].Type != JTokenType.Null) throw new ValidationException("Unsupported from_zone");
                if (node["choices"] is JArray choices && choices.Count != 0)
                {
                    if (actor != "opponent" || action != "pass" || choices.Count != 1 || !opponentCards.TryGetValue((string)choices[0], out long offered) || offered != 27204311) throw new ValidationException("Unsupported choices");
                }
                if (node["materials"] is JArray materials && materials.Count != 0)
                {
                    var materialIds = materials.Select(x => (string)x).ToArray();
                    if (actor != "player" || action != "summon" || copy == null || !playerCards.TryGetValue(copy, out long summonCard) || summonCard != 79606837 || materialIds.Length != 2 || materialIds.Distinct().Count() != 2 || !materialIds.All(id => playerCards.ContainsKey(id)) || !materialIds.Select(id => playerCards[id]).OrderBy(id => id).SequenceEqual(new long[] { 56410040, 97268402 })) throw new ValidationException("Unsupported Synchro materials");
                }
                if (actor == "player" && action == "summon" && copy != null && playerCards[copy] == 79606837 && (!(node["materials"] is JArray heraldMaterials) || heraldMaterials.Count != 2)) throw new ValidationException("Herald requires its supported materials");
                if (actor == "player" && node["timing"] != null && node["timing"].Type != JTokenType.Null) throw new ValidationException("Unsupported player timing");
                if (action != "summon" && ((node["placement"] != null && node["placement"].Type != JTokenType.Null) || (node["position"] != null && node["position"].Type != JTokenType.Null))) throw new ValidationException("Unsupported placement or position");
                if (!(actor == "player" && action == "activate") && node["targets"] is JArray otherTargets && otherTargets.Count != 0) throw new ValidationException("Unsupported targets");
                if (actor == "player" && action == "activate")
                {
                    var targets = node["targets"] as JArray;
                    string target = targets != null && targets.Count == 1 ? (string)targets[0] : null;
                    bool lucina = effect == "search" && copy != null && playerCards.TryGetValue(copy, out long card) && card == 13597785 && target != null && playerCards.TryGetValue(target, out long targetCard) && targetCard == 12375297 && player["main"].Any(x => (string)x["id"] == target);
                    bool herald = effect == "negate activation" && copy != null && playerCards.TryGetValue(copy, out long heraldCard) && heraldCard == 79606837 && (targets == null || targets.Count == 0) && node["costs"] is JArray tribute && tribute.Count == 1 && (string)tribute[0] == copy;
                    if (!lucina && !herald) throw new ValidationException("Unsupported activation effect, target, or cost");
                }
                if (actor == "opponent" && action != "activate" && action != "pass") throw new ValidationException("Unsupported opponent action");
                if (actor == "opponent" && action == "pass" && (copy != null || effect != "hand effect" || !(node["choices"] is JArray passChoices) || passChoices.Count != 1 || !opponentCards.TryGetValue((string)passChoices[0], out long passCard) || passCard != 27204311)) throw new ValidationException("Unsupported pass");
                if (actor == "opponent" && action == "activate" && (effect != "hand effect" || copy == null || !opponentCards.TryGetValue(copy, out long opponentCard) || !new long[] { 14558127, 94145021, 27204311 }.Contains(opponentCard))) throw new ValidationException("Unsupported opponent effect");
                if (action == "select" && effect != null) throw new ValidationException("Unsupported select effect");
                if (node["costs"] is JArray costs && costs.Count != 0 && !(actor == "player" && action == "activate" && effect == "negate activation" && copy != null && playerCards[copy] == 79606837 && costs.Count == 1 && (string)costs[0] == copy)) throw new ValidationException("Costs cannot be verified");
                if (node["targets"] is JArray allTargets && allTargets.Count > 1) throw new ValidationException("Multiple targets cannot be verified");
                if (actor == "opponent" && ((action == "activate" && copy != null && opponentCards[copy] == 27204311) || action == "pass"))
                {
                    var window = node["timing"];
                    if (window == null || (string)window["event"] != "summon" || ((int?)window["occurrence"] != 5 && (int?)window["occurrence"] != 6) || (int?)window["turn"] != 1 || (string)window["phase"] != "main1" || (int?)window["chain"] != 0) throw new ValidationException("Unsupported Nibiru window");
                }
                if (node["timing"] is JObject timing && (string)timing["event"] != "summon" && (int)timing["occurrence"] != 1) throw new ValidationException("Unsupported timing occurrence");
            }
            foreach (var variant in graph["variants"])
            {
                context = "Variant " + (string)variant["id"] + ": ";
                using (var duel = new LessonDuel(Environment.GetEnvironmentVariable("LESSON_VALIDATOR_ROOT"), document, (string)variant["id"]))
                {
                    var view = duel.View;
                    for (int step = 0; step < 2048 && !view.Complete; step++)
                    {
                        if (!String.IsNullOrEmpty(view.Error)) throw new ValidationException("Native engine rejected the lesson at prompt: " + view.Prompt);
                        bool advanced = false;
                        int count = view.Choices.Length;
                        for (int i = 0; i < count; i++)
                        {
                            duel.Choose(view.PromptId, i);
                            if (!String.IsNullOrEmpty(view.Error)) throw new ValidationException("Native engine rejected the lesson at prompt: " + view.Prompt);
                            if (view.Held) duel.Retry();
                            else { advanced = true; break; }
                        }
                        if (!advanced) throw new ValidationException("No authored choice is available at prompt: " + view.Prompt + ". Check card availability, costs, and summon allowance.");
                    }
                    if (!String.IsNullOrEmpty(view.Error)) throw new ValidationException("Native engine rejected the lesson at prompt: " + view.Prompt);
                    if (!view.Complete) throw new ValidationException("Step limit exceeded at prompt: " + view.Prompt);
                }
            }
            output.WriteLine("{\"valid\":true}");
        }
        catch (FileNotFoundException) { Environment.Exit(1); }
        catch (DllNotFoundException) { Environment.Exit(1); }
        catch (ValidationException e)
        {
            output.WriteLine(new JObject { ["valid"] = false, ["reason"] = context + e.Message }.ToString(Newtonsoft.Json.Formatting.None));
        }
        catch (Exception)
        {
            output.WriteLine(new JObject { ["valid"] = false, ["reason"] = context + "Invalid or unsupported lesson" }.ToString(Newtonsoft.Json.Formatting.None));
        }
    }
}
