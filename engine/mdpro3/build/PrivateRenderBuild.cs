using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.Build;
using UnityEngine;

public static class PrivateRenderBuild
{
    public static void Build()
    {
        var il2cpp = System.Environment.GetEnvironmentVariable("MDPRO_IL2CPP") == "1";
        PlayerSettings.SetScriptingBackend(NamedBuildTarget.Standalone, il2cpp ? ScriptingImplementation.IL2CPP : ScriptingImplementation.Mono2x);
        if (il2cpp) PlayerSettings.SetArchitecture(BuildTargetGroup.Standalone, 2);
        var options = new BuildPlayerOptions { scenes = System.Array.ConvertAll(EditorBuildSettings.scenes, scene => scene.path), locationPathName = System.Environment.GetEnvironmentVariable("MDPRO_RENDER_OUT"), target = BuildTarget.StandaloneOSX, options = BuildOptions.None, extraScriptingDefines = new[] { "MDPRO3_LESSON_PREVIEW" } };
        var result = BuildPipeline.BuildPlayer(options);
        if (result.summary.result != BuildResult.Succeeded)
            throw new System.Exception("Build failed: " + result.summary.result);
    }
}
