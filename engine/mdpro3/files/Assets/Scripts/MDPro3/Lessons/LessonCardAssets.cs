using System;
using System.IO;

namespace MDPro3.Lessons
{
    public interface ILessonCardAssets
    {
        string Catalog { get; }
        string Scripts { get; }
        string FindArt(int passcode);
    }

    // Prepared by the local card updater and Omega texture exporter.
    public sealed class LessonCardAssets : ILessonCardAssets
    {
        readonly string root;
        public LessonCardAssets(string root) => this.root = Path.GetFullPath(root);
        public string Catalog => Path.Combine(root, "Data/locales/en-US/cards.cdb");
        public string Scripts => Path.Combine(root, "Data/script.zip");

        public string FindArt(int passcode)
        {
            if (passcode <= 0) return null;
            string path = Path.Combine(root, "Art", passcode + ".jpg");
            if (!File.Exists(path)) path = Path.ChangeExtension(path, ".png");
            return File.Exists(path) ? new Uri(path).AbsoluteUri : null;
        }
    }
}
