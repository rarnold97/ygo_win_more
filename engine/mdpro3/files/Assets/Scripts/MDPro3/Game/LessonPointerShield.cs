using UnityEngine;
using UnityEngine.UI;

namespace MDPro3
{
    public sealed class LessonPointerShield : MonoBehaviour, ICanvasRaycastFilter
    {
        public bool IsRaycastLocationValid(Vector2 screenPosition, Camera eventCamera)
        {
            return LessonBoard.ContainsPointer(screenPosition);
        }
    }
}
