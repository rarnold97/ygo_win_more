namespace MDPro3.Lessons
{
    public sealed class LessonView
    {
        public string Prompt = "", Hint = "", Status = "", Error = "";
        public bool Held, Complete;
        public long PromptId;
        public string[] Choices = System.Array.Empty<string>(), Log = System.Array.Empty<string>();
        public LessonCard[] Cards = System.Array.Empty<LessonCard>();
        public int PlayerLP, OpponentLP, OpponentHandCount;
    }

    public sealed class LessonCard
    {
        public int Passcode, Seat, Sequence;
        public string Name = "", Zone = "", Position = "";
    }
}
