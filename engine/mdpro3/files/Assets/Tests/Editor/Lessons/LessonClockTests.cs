using System;
using System.Linq;
using System.Reflection;
using NUnit.Framework;

namespace MDPro3.Lessons.Tests
{
    public class LessonClockTests
    {
        [TestCase(0d, 86400)]
        [TestCase(60d, 86340)]
        [TestCase(86399d, 1)]
        [TestCase(86400d, 0)]
        [TestCase(90000d, 0)]
        public void RemainingTimeUsesFullDay(double elapsed, int expected)
        {
            Type board = AppDomain.CurrentDomain.GetAssemblies().Select(a => a.GetType("MDPro3.LessonBoard")).First(t => t != null);
            MethodInfo remaining = board.GetMethod("RemainingSeconds", BindingFlags.Public | BindingFlags.Static);
            Assert.AreEqual(expected, remaining.Invoke(null, new object[] { elapsed }));
        }
    }
}
