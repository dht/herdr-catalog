using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;

public static class CompanyBuild
{
    [MenuItem("Herdr/Build Company Web")]
    public static void Export()
    {
        if (!Application.isBatchMode && !EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
        if (EditorUserBuildSettings.activeBuildTarget != BuildTarget.WebGL)
            throw new InvalidOperationException("Switch to Web in Build Profiles before exporting.");
        var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        var company = new GameObject("Clay").AddComponent<Company>();
        var camera = new GameObject("Overview").AddComponent<Camera>();
        company.overview = camera;
        camera.clearFlags = CameraClearFlags.SolidColor;
        camera.backgroundColor = new Color32(19, 21, 37, 255);
        camera.orthographic = true;
        camera.transform.position = new Vector3(4, 17, -20);
        camera.transform.LookAt(new Vector3(0, .36f, 0));
        var sun = new GameObject("Sun").AddComponent<Light>();
        sun.type = LightType.Directional;
        sun.transform.rotation = Quaternion.Euler(48, -30, 0);
        RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Flat;
        RenderSettings.ambientLight = new Color(.64f, .68f, .8f);
        // Serialize primitive references so Web builds keep their meshes and shader.
        var cube = GameObject.CreatePrimitive(PrimitiveType.Cube);
        var cylinder = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
        company.cube = cube.GetComponent<MeshFilter>().sharedMesh;
        company.cylinder = cylinder.GetComponent<MeshFilter>().sharedMesh;
        company.surface = cube.GetComponent<MeshRenderer>().sharedMaterial;
        UnityEngine.Object.DestroyImmediate(cube);
        UnityEngine.Object.DestroyImmediate(cylinder);
        const string path = "Assets/Clay.generated.unity";
        if (!EditorSceneManager.SaveScene(scene, path)) throw new IOException("Scene save failed.");
        PlayerSettings.companyName = "Herdr";
        PlayerSettings.productName = "Clay Company";
        PlayerSettings.WebGL.template = "PROJECT:Clay";
        PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Disabled;
        var output = Path.GetFullPath(Path.Combine(Application.dataPath, "..", "web"));
        var report = BuildPipeline.BuildPlayer(new [] { path }, output, BuildTarget.WebGL, BuildOptions.None);
        if (report.summary.result != BuildResult.Succeeded)
            throw new InvalidOperationException("Web build failed.");
    }
}
