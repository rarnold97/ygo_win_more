using System;
using System.Collections;
using System.IO;
using MDPro3.Lessons;
using MDPro3.Servant;
using Newtonsoft.Json.Linq;
using UnityEngine;
#if ENABLE_INPUT_SYSTEM
using UnityEngine.InputSystem;
#endif

namespace MDPro3
{
    public sealed class LessonBoard : MonoBehaviour
    {
        static LessonBoard instance;
        Rect panelRect;
        int capturedPointerFrame = -1;
        Texture2D buttonTexture, buttonHover, titleLine;
        LessonDocument document;
        LessonDuel duel;
        HandTestDuel handDuel;
        int handTurn = -1, handResponder = -1;
        ReplayLine replay;
        int step;
        bool autoplay, wrongCard;
        float nextStep;
        public static bool PlayingReplay => instance != null && instance.replay != null;
        bool Ready => Program.instance.ocgcore.DuelBGManager.loaded && OcgCore.packages.Count == 0 && Time.unscaledTime >= nextStep;
        bool CardStep => step < replay.Steps.Count && (string)replay.Nodes[step]["actor"] == "player" &&
            replay.Steps[step].Length >= 10 && replay.Steps[step][5] == 0 &&
            (replay.Steps[step][6] == 2 || replay.Steps[step][6] == 4 || replay.Steps[step][6] == 8);
        string variant = "", error = "";
        bool hint, resetting, shortcuts, timedOut;
        double clockStarted, clockStopped = -1;
        public static int RemainingSeconds(double elapsed) => Math.Max(0, 86400 - (int)Math.Min(86400, Math.Floor(Math.Max(0, elapsed))));
        Rect menuRect, closeRect, dialogRect;
        readonly Rect[] actionRects = new Rect[4];
        Texture2D[] icons;
        Rect hintRect, retryRect, restartRect, variantRect;

        public void Initialize()
        {
            instance = this;
            buttonTexture = Resources.Load<Texture2D>("LessonHUD/GUI_CommonButtonS");
            buttonHover = Resources.Load<Texture2D>("LessonHUD/GUI_CommonButtonS_Over");
            titleLine = Resources.Load<Texture2D>("LessonHUD/GUI_CommonWindowDialog_TitleLine");
            icons = new[] { Resources.Load<Texture2D>("LessonHUD/GUI_CommonIcon_Hint"), Resources.Load<Texture2D>("LessonHUD/GUI_Log_Return"), Resources.Load<Texture2D>("LessonHUD/GUI_CommonButtonPager_Arrow"), Resources.Load<Texture2D>("LessonHUD/GUI_CommonIcon_Arrow"), Resources.Load<Texture2D>("LessonHUD/GUI_CommonIcon_Close") };
            titleLine = Whiten(titleLine);
            for (int i = 0; i < icons.Length; i++) icons[i] = Whiten(icons[i]);
            try
            {
                if (Boot.HandTestMode)
                {
                    UIManager.HideFPS();
                    Program.exitOnReturn = true;
                    OcgCore.condition = OcgCore.Condition.Duel;
                    OcgCore.isFirst = true;
                    Program.instance.ocgcore.returnServant = Program.instance.menu;
                    OcgCore.timeLimit = 0;
                    OcgCore.inPuzzle = true;
                    Program.instance.ShiftToServant(Program.instance.ocgcore);
                    OcgCore.handler = Respond;
                    StartHandTest();
                    return;
                }
                if (string.IsNullOrEmpty(Boot.LessonPath) || string.IsNullOrEmpty(Boot.LessonDataRoot) || !Path.IsPathRooted(Boot.LessonPath) || !Path.IsPathRooted(Boot.LessonDataRoot))
                    throw new InvalidDataException("Lesson and data paths must be absolute.");
                using var file = new FileStream(Boot.LessonPath, FileMode.Open, FileAccess.Read, FileShare.Read);
                if (file.Length > 1048576) throw new InvalidDataException("Lesson exceeds 1 MiB.");
                byte[] bytes = new byte[(int)file.Length];
                int offset = 0, read;
                while (offset < bytes.Length && (read = file.Read(bytes, offset, bytes.Length - offset)) > 0) offset += read;
                if (offset != bytes.Length) throw new EndOfStreamException("Lesson file was truncated.");
                document = LessonDocument.Parse(bytes);
                UIManager.HideFPS();
                if ((string)document.Data["setup"]["rules"] == ReplayLine.Rules)
                    replay = new ReplayLine(document);
                foreach (JToken item in (JArray)document.Data["graph"]["variants"])
                    if (variant == "" || (bool?)item["watch_default"] == true) variant = (string)item["id"];
                Program.exitOnReturn = true;
                OcgCore.condition = OcgCore.Condition.Duel;
                OcgCore.isFirst = true;
                Program.instance.ocgcore.returnServant = Program.instance.menu;
                OcgCore.timeLimit = 0;
                OcgCore.inPuzzle = true;
                Program.instance.ShiftToServant(Program.instance.ocgcore);
                OcgCore.handler = Respond;
                if (replay != null) StartReplay();
                else StartVariant(variant);
            }
            catch (Exception ex) { error = ex.Message; }
        }

        Texture2D Whiten(Texture2D source)
        {
            if (source == null) return null;
            Color32[] pixels = source.GetPixels32();
            for (int i = 0; i < pixels.Length; i++) pixels[i] = new Color32(255, 255, 255, pixels[i].a);
            Texture2D result = new Texture2D(source.width, source.height, TextureFormat.RGBA32, false);
            result.SetPixels32(pixels);
            result.Apply();
            return result;
        }

        void Receive(byte[] bytes)
        {
            if (Boot.HandTestMode && bytes.Length > 1)
            {
                if (bytes[0] == 40) handTurn = bytes[1];
                if ((bytes[0] >= 10 && bytes[0] <= 26) || (bytes[0] >= 140 && bytes[0] <= 143))
                    handResponder = bytes[0] == 23 && bytes.Length > 2 ? bytes[2] : bytes[1];
            }
            byte[] packet = new byte[bytes.Length + 1];
            packet[0] = 1;
            bytes.CopyTo(packet, 1);
            TcpHelper.AddDateJumoLine(packet);
        }

        void Respond(byte[] bytes)
        {
            if (resetting) return;
            if (Boot.HandTestMode)
            {
                try { handDuel?.Respond(bytes); }
                catch (Exception ex)
                {
                    error = ex.Message;
                    Program.instance.ocgcore.DisarmLessonResponse();
                }
                return;
            }
            if (!timedOut && RemainingSeconds(Time.realtimeSinceStartupAsDouble - clockStarted) > 0)
                duel?.Respond(bytes);
        }

        void StartHandTest()
        {
            handDuel?.Dispose(); handDuel = null;
            handTurn = handResponder = -1; error = "";
            try
            {
                handDuel = new HandTestDuel(Boot.LessonDataRoot, Boot.HandTestFirst, Boot.HandTestSecond, Boot.OrderedHands, Receive);
                handDuel.Start();
            }
            catch (Exception ex) { handDuel?.Dispose(); handDuel = null; error = ex.Message; }
        }

        void StartReplay()
        {
            step = 0;
            autoplay = wrongCard = false;
            foreach (var packet in replay.Opening) Receive(packet);
            nextStep = Time.unscaledTime + .5f;
        }

        void Advance()
        {
            var packet = replay.Steps[step++];
            if (packet.Length != 0) Receive(packet);
            wrongCard = false;
            nextStep = Time.unscaledTime + .25f;
            if (step == replay.Steps.Count) autoplay = false;
        }

        public static bool TryReplayCard(GPS card)
        {
            if (!PlayingReplay || instance.autoplay || !instance.Ready || !instance.CardStep) return false;
            var packet = instance.replay.Steps[instance.step];
            if (card.controller == packet[5] && card.location == packet[6] && card.sequence == packet[7])
                instance.Advance();
            else instance.wrongCard = true;
            return true;
        }

        void StartVariant(string id)
        {
            duel?.Dispose(); duel = null;
            variant = id; error = ""; hint = ((string)document.Data["id"] ?? "").StartsWith("tutorial-", StringComparison.Ordinal);
            timedOut = false; clockStopped = -1; clockStarted = Time.realtimeSinceStartupAsDouble;
            try { duel = new LessonDuel(Boot.LessonDataRoot, document, id, Receive); }
            catch (Exception ex) { error = ex.Message; }
        }

        IEnumerator Reset(string id)
        {
            resetting = true;
            do
            {
                Program.instance.ocgcore.DisarmLessonResponse();
                Program.instance.ocgcore.DuelBGManager.ClearResponse();
                if (Program.instance.ocgcore.currentPopup != null)
                {
                    var popup = Program.instance.ocgcore.currentPopup;
                    popup.whenQuitDo = null;
                    popup.gameObject.SetActive(false);
                    popup.Hide();
                    Destroy(popup.gameObject);
                }
                Program.instance.ocgcore.messageDispatcher.playerResponed = true;
                yield return null;
            } while (OcgCore.packages.Count != 0);
            Program.instance.ocgcore.DisarmLessonResponse();
            if (Boot.HandTestMode) StartHandTest(); else StartVariant(id);
            resetting = false;
        }

        IEnumerator Retry()
        {
            resetting = true;
            while (OcgCore.packages.Count != 0) yield return null;
            duel.RetryField();
            resetting = false;
        }

        public static bool ContainsPointer(Vector2 screenPosition)
        {
            if (instance == null || !instance.isActiveAndEnabled) return false;
            Vector2 guiPosition = new Vector2(screenPosition.x, Screen.height - screenPosition.y);
            return instance.capturedPointerFrame == Time.frameCount || instance.panelRect.Contains(guiPosition) || (instance.shortcuts && instance.dialogRect.Contains(guiPosition));
        }

        void OnDestroy() { if (instance == this) instance = null; if (titleLine != null) Destroy(titleLine); if (icons != null) foreach (Texture2D icon in icons) if (icon != null) Destroy(icon); duel?.Dispose(); handDuel?.Dispose(); if (Boot.LessonMode) OcgCore.handler = null; }

        void Update()
        {
#if ENABLE_INPUT_SYSTEM
            if (Boot.HandTestMode)
            {
                var handKeyboard = UserInput.InputFieldActivating() ? null : Keyboard.current;
                if (!resetting && handKeyboard?.rKey.wasPressedThisFrame == true) StartCoroutine(Reset(""));
                return;
            }
            if (replay != null)
            {
                var keys = UserInput.InputFieldActivating() ? null : Keyboard.current;
                var mouse = Mouse.current;
                int button = -1;
                if (mouse != null && mouse.leftButton.wasPressedThisFrame)
                {
                    var pos = mouse.position.ReadValue();
                    pos.y = Screen.height - pos.y;
                    if (panelRect.Contains(pos))
                    {
                        capturedPointerFrame = Time.frameCount;
                        if (pos.y >= panelRect.y + 50) button = (int)((pos.x-panelRect.x)*3/panelRect.width);
                    }
                }
                if (step < replay.Steps.Count && (button == 1 || keys?.spaceKey.wasPressedThisFrame == true))
                {
                    autoplay = !autoplay;
                    wrongCard = false;
                }
                if (!Ready) return;
                if (button == 2 || keys?.rKey.wasPressedThisFrame == true) StartReplay();
                else if (step < replay.Steps.Count && (button == 0 || keys?.rightArrowKey.wasPressedThisFrame == true ||
                    autoplay && Time.unscaledTime >= nextStep + 1.25f)) Advance();
                return;
            }
            if (duel == null) return;
            LessonView view = duel.View;
            if (view.Complete && clockStopped < 0) clockStopped = Time.realtimeSinceStartupAsDouble;
            if (!view.Complete && !timedOut && RemainingSeconds(Time.realtimeSinceStartupAsDouble - clockStarted) == 0)
            {
                timedOut = true;
                clockStopped = Time.realtimeSinceStartupAsDouble;
                Program.instance.ocgcore.DisarmLessonResponse();
                Program.instance.ocgcore.DuelBGManager.ClearResponse();
            }
            bool available = !resetting && Program.instance.ocgcore.DuelBGManager.loaded;
            float width = Mathf.Min(660, Screen.width - 20);
            float left = (Screen.width - width) / 2;
            float unit = Mathf.Min(80, (width - 55) / 5);
            menuRect = new Rect(left + width - unit - 8, 12, unit, 34);
            hintRect = new Rect(menuRect.x - unit * 4, 12, unit - 3, 34);
            retryRect = new Rect(menuRect.x - unit * 3, 12, unit - 3, 34);
            restartRect = new Rect(menuRect.x - unit * 2, 12, unit - 3, 34);
            variantRect = new Rect(menuRect.x - unit, 12, unit - 3, 34);
            dialogRect = new Rect(left + width - Mathf.Min(width - 16, 380), 52, Mathf.Min(width - 16, 372), 250);
            closeRect = new Rect(dialogRect.xMax - 34, dialogRect.y + 8, 26, 26);
            for (int i = 0; i < 4; i++) actionRects[i] = new Rect(dialogRect.x + 10, dialogRect.y + 43 + i * 48, dialogRect.width - 20, 44);
            Vector2 pointer = Mouse.current != null ? Mouse.current.position.ReadValue() : Vector2.zero;
            pointer.y = Screen.height - pointer.y;
            bool click = Mouse.current != null && Mouse.current.leftButton.wasPressedThisFrame;
            Keyboard keyboard = UserInput.InputFieldActivating() ? null : Keyboard.current;
            if (click && (panelRect.Contains(pointer) || (shortcuts && dialogRect.Contains(pointer)))) capturedPointerFrame = Time.frameCount;
            if ((keyboard != null && keyboard.f1Key.wasPressedThisFrame) || (click && menuRect.Contains(pointer)) || (shortcuts && click && closeRect.Contains(pointer))) shortcuts = !shortcuts;
            bool dialogClick = shortcuts && click && dialogRect.Contains(pointer);
            if ((click && hintRect.Contains(pointer)) || (dialogClick && actionRects[0].Contains(pointer)) || (keyboard != null && keyboard.hKey.wasPressedThisFrame))
            {
                hint = !hint;
                shortcuts = false;
            }
            if (!available) return;
            if (!timedOut && view.Held && ((click && retryRect.Contains(pointer)) || (dialogClick && actionRects[1].Contains(pointer)) || (keyboard != null && keyboard.tKey.wasPressedThisFrame)))
            {
                shortcuts = false;
                StartCoroutine(Retry());
            }
            else if ((click && restartRect.Contains(pointer)) || (dialogClick && actionRects[2].Contains(pointer)) || (keyboard != null && keyboard.rKey.wasPressedThisFrame))
            {
                shortcuts = false;
                StartCoroutine(Reset(variant));
            }
            else if ((click && variantRect.Contains(pointer)) || (dialogClick && actionRects[3].Contains(pointer)) || (keyboard != null && keyboard.vKey.wasPressedThisFrame))
            {
                shortcuts = false;
                JArray variants = (JArray)document.Data["graph"]["variants"];
                int index = 0;
                for (int i = 0; i < variants.Count; i++) if ((string)variants[i]["id"] == variant) index = i;
                StartCoroutine(Reset((string)variants[(index + 1) % variants.Count]["id"]));
            }
#endif
        }

        void OnGUI()
        {
            float width = Mathf.Min(660, Screen.width - 20);
            float left = (Screen.width - width) / 2;
            GUIStyle label = new GUIStyle(GUI.skin.label) { fontSize = 16, wordWrap = true };
            label.normal.textColor = Color.white;
            Color previous = GUI.color;
            if (Boot.HandTestMode)
            {
                panelRect = new Rect(left, 6, width, 52);
                GUI.color = new Color(.025f, .065f, .11f, .98f);
                GUI.DrawTexture(panelRect, Texture2D.whiteTexture);
                GUI.color = previous;
                label.wordWrap = false;
                label.clipping = TextClipping.Clip;
                GUI.Label(new Rect(left + 10, 9, width - 20, 22),
                    $"Seat 0: {Path.GetFileNameWithoutExtension(Boot.HandTestFirst)} (near)  •  Seat 1: {Path.GetFileNameWithoutExtension(Boot.HandTestSecond)} (far)", label);
                GUI.Label(new Rect(left + 10, 32, width - 20, 22), error != "" ? "R: Restart   •   " + error :
                    $"Turn: {(handTurn < 0 ? "—" : "Seat " + handTurn)}     Responding: {(handResponder < 0 ? "—" : "Seat " + handResponder)}     R: Restart", label);
                return;
            }
            if (replay != null)
            {
                panelRect = new Rect(left,6,width,86);
                GUI.color = new Color(.025f,.065f,.11f,.98f);
                GUI.DrawTexture(panelRect,Texture2D.whiteTexture);
                GUI.color = previous;
                bool done = step == replay.Nodes.Count;
                var node = replay.Nodes[done ? step-1 : step];
                string actor = (string)node["actor"] == "player" ? "You" : "Opponent";
                string guidance = done ? "Complete" : wrongCard ? "Try another card" :
                    CardStep && !autoplay ? "Select the card or use Next" :
                    (bool?)node["presentation"]["annotation"] == true ? "Text only" : "Recorded line";
                label.fontSize = 14;
                label.richText = false;
                GUI.Label(new Rect(left+10,9,width-20,23), $"Turn {node["presentation"]["turn"]}    {Math.Min(step+1,replay.Nodes.Count)} / {replay.Nodes.Count}    {guidance}",label);
                label.normal.textColor = new Color(1,.84f,.45f);
                GUI.Label(new Rect(left+10,30,width-20,24),actor + "   " + (string)node["note"],label);
                string[] controls = {done ? "Complete" : "Next  →", autoplay ? "Pause  [Space]" : "Play  [Space]", "Restart  [R]"};
                for (int i=0;i<3;i++)
                    GUI.Box(new Rect(left+width*i/3+3,56,width/3-6,32),controls[i]);
                return;
            }
            LessonView view = duel != null ? duel.View : null;
            string objective = !shortcuts && hint && view != null ? (string)document.Data["title"] + " — " + (string)document.Data["objective"] : "";
            string message = shortcuts ? "" : error != "" ? "Error: " + error : view == null ? "" :
                timedOut ? "Time expired. Press R to restart." : view.Held ? view.Status + " Retry or restart?" : view.Error != "" ? "Error: " + view.Error :
                !shortcuts && hint && !view.Complete ? view.Hint : "";
            float textWidth = width - 20;
            float objectiveHeight = objective != "" ? label.CalcHeight(new GUIContent(objective), textWidth) : 0;
            float messageHeight = message != "" ? label.CalcHeight(new GUIContent(message), textWidth) : 0;
            float height = 46 + objectiveHeight + messageHeight + (objectiveHeight > 0 && messageHeight > 0 ? 4 : 0) + (objectiveHeight > 0 || messageHeight > 0 ? 8 : 0);
            panelRect = new Rect(left, 6, width, height);
            GUI.color = new Color(.12f, .25f, .31f, .98f);
            GUI.DrawTexture(panelRect, Texture2D.whiteTexture);
            GUI.color = new Color(0.025f, 0.065f, 0.11f, 0.98f);
            GUI.DrawTexture(new Rect(left + 1, 7, width - 2, height - 2), Texture2D.whiteTexture);
            if (titleLine != null) { GUI.color = Color.white; GUI.DrawTexture(new Rect(left + 5, 6, width - 10, 4), titleLine); }
            GUI.color = previous;
            float textY = 50;
            if (objectiveHeight > 0)
            {
                GUI.Label(new Rect(left + 10, textY, textWidth, objectiveHeight), objective, label);
                textY += objectiveHeight + 4;
            }
            if (messageHeight > 0) GUI.Label(new Rect(left + 10, textY, textWidth, messageHeight), message, label);
            if (duel == null) return;
            int remaining = RemainingSeconds((clockStopped < 0 ? Time.realtimeSinceStartupAsDouble : clockStopped) - clockStarted);
            GUI.Label(new Rect(10, 10, 110, 25), string.Format("{0:00}:{1:00}:{2:00}", remaining / 3600, remaining / 60 % 60, remaining % 60), label);
            string name = variant;
            foreach (JToken item in (JArray)document.Data["graph"]["variants"])
                if ((string)item["id"] == variant) name = (string)item["name"];
            float statusWidth = Mathf.Max(0, hintRect.x - left - 15);
            GUIStyle title = new GUIStyle(GUI.skin.label) { fontSize = 13, fontStyle = FontStyle.Bold, clipping = TextClipping.Clip };
            title.normal.textColor = new Color(.95f, .79f, .39f);
            GUIStyle subtitle = new GUIStyle(GUI.skin.label) { fontSize = 11, clipping = TextClipping.Clip };
            subtitle.normal.textColor = new Color(.75f, .88f, .92f);
            GUI.Label(new Rect(left + 10, 10, statusWidth, 18), name, title);
            GUI.Label(new Rect(left + 10, 27, statusWidth, 18), view.Prompt, subtitle);
            Rect[] buttons = { hintRect, retryRect, restartRect, variantRect, menuRect };
            string[] keys = { "H", "T", "R", "V", "F1" };
            string[] names = { "Hint", "Retry", "Restart", "Variant", "Guide" };
            bool available = !resetting && Program.instance.ocgcore.DuelBGManager.loaded;
            Vector2 mouse = Vector2.zero;
#if ENABLE_INPUT_SYSTEM
            if (Mouse.current != null) { mouse = Mouse.current.position.ReadValue(); mouse.y = Screen.height - mouse.y; }
#endif
            GUIStyle badge = new GUIStyle(GUI.skin.label) { fontSize = 10, fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleCenter };
            badge.normal.textColor = Color.white;
            GUIStyle rowTitle = new GUIStyle(GUI.skin.label) { fontSize = 13, fontStyle = FontStyle.Bold, clipping = TextClipping.Clip };
            rowTitle.normal.textColor = Color.white;
            GUIStyle rowDetail = new GUIStyle(GUI.skin.label) { fontSize = 11, clipping = TextClipping.Clip };
            rowDetail.normal.textColor = new Color(.68f, .81f, .86f);
            for (int i = 0; i < buttons.Length; i++)
            {
                bool enabled = i == 0 || i == 4 || (available && (i != 1 || (view.Held && !timedOut)));
                bool hovered = buttons[i].Contains(mouse);
                GUI.color = enabled ? Color.white : new Color(.4f, .4f, .4f, .7f);
                Texture2D surface = hovered && enabled && buttonHover != null ? buttonHover : buttonTexture;
                if (surface != null) GUI.DrawTexture(buttons[i], surface, ScaleMode.StretchToFill);
                else GUI.DrawTexture(buttons[i], Texture2D.whiteTexture);
                GUI.color = enabled ? new Color(.24f, .70f, .78f) : new Color(.35f, .40f, .42f);
                GUI.DrawTexture(new Rect(buttons[i].x + 3, buttons[i].yMax - 3, buttons[i].width - 6, 1), Texture2D.whiteTexture);
                GUI.color = enabled ? (i == 0 ? new Color(1f, .82f, .40f) : new Color(.45f, .90f, .96f)) : new Color(.55f, .60f, .62f);
                if (i < 4 && icons != null && icons[i] != null) GUI.DrawTexture(new Rect(buttons[i].x + 8, buttons[i].y + 7, 20, 20), icons[i], ScaleMode.ScaleToFit);
                if (i == 4) GUI.color = Color.white;
                if (i == 4) GUI.Label(new Rect(buttons[i].x + 5, buttons[i].y + 3, buttons[i].width - 30, 27), "GUIDE", badge);
                Rect key = new Rect(buttons[i].xMax - 25, buttons[i].y + 7, 20, 20);
                GUI.color = enabled ? new Color(.40f, .70f, .75f) : new Color(.35f, .38f, .39f);
                GUI.DrawTexture(key, Texture2D.whiteTexture);
                GUI.color = new Color(.06f, .14f, .18f);
                GUI.DrawTexture(new Rect(key.x + 1, key.y + 1, key.width - 2, key.height - 2), Texture2D.whiteTexture);
                GUI.color = enabled ? Color.white : Color.gray;
                GUI.Label(key, keys[i], badge);
            }
            GUI.color = previous;
            if (shortcuts)
            {
                GUI.color = new Color(.025f, .065f, .11f, .99f);
                GUI.DrawTexture(dialogRect, Texture2D.whiteTexture);
                GUI.color = new Color(.16f, .75f, .83f);
                GUI.DrawTexture(new Rect(dialogRect.x, dialogRect.y, dialogRect.width, 2), Texture2D.whiteTexture);
                GUI.color = Color.white;
                GUI.Label(new Rect(dialogRect.x + 12, dialogRect.y + 5, dialogRect.width - 50, 20), "LESSON SHORTCUTS", title);
                GUI.Label(new Rect(dialogRect.x + 12, dialogRect.y + 23, dialogRect.width - 50, 19), "Select an action or press its key", subtitle);
                if (titleLine != null) GUI.DrawTexture(new Rect(dialogRect.x + 8, dialogRect.y + 39, dialogRect.width - 16, 3), titleLine);
                GUI.color = new Color(.45f, .90f, .96f);
                if (icons != null && icons[4] != null) GUI.DrawTexture(closeRect, icons[4], ScaleMode.ScaleToFit);
                string[] details = { "Show or hide the lesson hint", "Retry the current held position", "Restart the current lesson", "Switch to the next variant" };
                for (int i = 0; i < 4; i++)
                {
                    bool enabled = i == 0 || (available && (i != 1 || (view.Held && !timedOut)));
                    GUI.color = enabled ? (actionRects[i].Contains(mouse) ? new Color(.12f, .38f, .48f) : new Color(.07f, .15f, .22f)) : new Color(.10f, .12f, .14f);
                    GUI.DrawTexture(actionRects[i], Texture2D.whiteTexture);
                    GUI.color = enabled ? (i == 0 ? new Color(1f, .82f, .40f) : new Color(.45f, .90f, .96f)) : new Color(.55f, .60f, .62f);
                    if (icons != null && icons[i] != null) GUI.DrawTexture(new Rect(actionRects[i].x + 8, actionRects[i].y + 10, 24, 24), icons[i], ScaleMode.ScaleToFit);
                    Rect key = new Rect(actionRects[i].xMax - 30, actionRects[i].y + 11, 22, 22);
                    GUI.color = enabled ? new Color(.40f, .70f, .75f) : new Color(.35f, .38f, .39f);
                    GUI.DrawTexture(key, Texture2D.whiteTexture);
                    GUI.color = new Color(.06f, .14f, .18f);
                    GUI.DrawTexture(new Rect(key.x + 1, key.y + 1, key.width - 2, key.height - 2), Texture2D.whiteTexture);
                    GUI.color = enabled ? Color.white : Color.gray;
                    GUI.Label(key, keys[i], badge);
                    float rowWidth = Mathf.Max(0, actionRects[i].width - 82);
                    GUI.Label(new Rect(actionRects[i].x + 40, actionRects[i].y + 3, rowWidth, 18), names[i], rowTitle);
                    GUI.Label(new Rect(actionRects[i].x + 40, actionRects[i].y + 22, rowWidth, 17), details[i], rowDetail);
                }
                GUI.color = previous;
            }

        }
    }
}
