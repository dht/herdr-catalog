using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Scripting;

// Each zone has a round production line and an independent project color.
public sealed class Company : MonoBehaviour
{
    public Mesh cube;
    public Mesh cylinder;
    public Material surface;
    public Camera overview;

    [Serializable] public class Worker { public string id, status; public int project; }
    [Serializable] public class Snapshot { public Worker[] workers; public string selected; }
    sealed class Figure
    {
        public Transform root, left, right;
        public float phase;
        public int zone;
        public bool stopped;
    }

    readonly Dictionary<int, Material> paints = new Dictionary<int, Material>();
    readonly List<Figure> people = new List<Figure>();
    static readonly int[] Accent = { 0x61e6bc, 0xffb955, 0xb89bff };
    const int Ink = 0x22263f;
    const int White = 0xf5f2e7;
    static Vector3 Center(int zone) => new Vector3((zone - 1) * 6.4f, 0, 0);

    Transform Part(Transform parent, Vector3 at, Vector3 size, int rgb, bool round = false)
    {
        var item = new GameObject(round ? "Drum" : "Block");
        item.transform.SetParent(parent, false);
        item.transform.localPosition = at;
        if (round) size.y *= 0.5f;
        item.transform.localScale = size;
        item.AddComponent<MeshFilter>().sharedMesh = round ? cylinder : cube;
        if (!paints.TryGetValue(rgb, out var paint))
        {
            paint = new Material(surface);
            paint.color = new Color32((byte)(rgb >> 16), (byte)(rgb >> 8), (byte)rgb, 255);
            paints.Add(rgb, paint);
        }
        item.AddComponent<MeshRenderer>().sharedMaterial = paint;
        return item.transform;
    }

    void Awake()
    {
        Application.targetFrameRate = -1;
        for (int i = 0; i < 3; ++i)
        {
            var hub = new GameObject("Project " + (i + 1)).transform;
            hub.SetParent(transform, false);
            hub.localPosition = Center(i);
            Part(hub, new Vector3(0, -.26f, 0), new Vector3(6, .44f, 6), Ink, true);
            Part(hub, new Vector3(0, -.06f, 0), new Vector3(5.86f, .08f, 5.86f), Accent[i], true);
            Part(hub, new Vector3(0, -.02f, 0), new Vector3(5.72f, .04f, 5.72f), 0x464d68, true);
            Part(hub, new Vector3(0, .31f, 0), new Vector3(2.4f, .62f, 2.4f), Ink, true);
            Part(hub, new Vector3(0, .68f, 0), new Vector3(2.62f, .12f, 2.62f), White, true);
            for (int j = 0; j < 3; ++j)
            {
                float x = (j - 1) * .69f;
                Part(hub, new Vector3(x, .84f, 0), new Vector3(.1f, .2f, .1f), Ink);
                Part(hub, new Vector3(x, 1.08f, 0), new Vector3(.64f, .46f, .08f), Ink);
                Part(hub, new Vector3(x, 1.08f, -.05f), new Vector3(.55f, .36f, .025f), Accent[i]);
                Part(hub, new Vector3(x, .76f, -.32f), new Vector3(.5f, .04f, .2f), Ink);
            }
        }
        var sample = new Worker[10];
        for (int i = 0; i < sample.Length; ++i)
            sample[i] = new Worker { id = i.ToString(), project = i % 3 };
        Show(new Snapshot { workers = sample, selected = "0" });
    }

    [Preserve]
    public void LoadCompany(string json)
    {
        var state = JsonUtility.FromJson<Snapshot>(json);
        if (state?.workers != null) Show(state);
    }

    void Show(Snapshot state)
    {
        foreach (var figure in people) Destroy(figure.root.gameObject);
        people.Clear();
        int[] counts = new int[3], slot = new int[3];
        foreach (var worker in state.workers) ++counts[Mathf.Clamp(worker.project, 0, 2)];
        foreach (var worker in state.workers)
        {
            int zone = Mathf.Clamp(worker.project, 0, 2);
            var root = new GameObject("Worker").transform;
            root.SetParent(transform, false);
            root.localScale = Vector3.one * Mathf.Min(1, 16f / counts[zone]);
            var figure = new Figure {
                root = root, zone = zone,
                phase = 2 * Mathf.PI * slot[zone]++ / counts[zone],
                stopped = worker.status != null && worker.status != "working"
            };
            figure.left = Part(root, new Vector3(-.106f, .133f, 0), new Vector3(.15f, .26f, .18f), Ink);
            figure.right = Part(root, new Vector3(.106f, .133f, 0), new Vector3(.15f, .26f, .18f), Ink);
            Part(root, new Vector3(0, .39f, 0), new Vector3(.46f, .36f, .34f), Accent[zone]);
            Part(root, new Vector3(0, .735f, 0), new Vector3(.45f, .37f, .42f), White);
            Part(root, new Vector3(0, .735f, .216f), new Vector3(.33f, .15f, .04f), Ink);
            Part(root, new Vector3(0, .95f, 0), new Vector3(.36f, .085f, .36f),
                 worker.status == "failed" ? 0xff6579 : worker.status == "done" ? 0x77ffb1 : Accent[zone]);
            if (worker.id == state.selected)
                Part(root, new Vector3(0, .018f, 0), new Vector3(.75f, .036f, .75f), White, true);
            people.Add(figure);
        }
    }

    void Update()
    {
        overview.orthographicSize = Mathf.Max(4.1f, 10.4f / overview.aspect);
        foreach (var p in people)
        {
            // Keep slots evenly spaced. Idle workers face the project desk on the inner lane.
            float a = p.phase + (p.stopped ? 0 : Time.time * .36f);
            var radial = new Vector3(Mathf.Cos(a), 0, Mathf.Sin(a));
            float step = p.stopped ? 0 : Mathf.Sin(Time.time * 7 + p.phase);
            p.root.localPosition = Center(p.zone) + radial * (p.stopped ? 1.66f : 2.32f)
                                  + Vector3.up * (Mathf.Abs(step) * .045f);
            p.root.localRotation = Quaternion.LookRotation(p.stopped ? -radial : Vector3.Cross(radial, Vector3.up));
            p.left.localRotation = Quaternion.Euler(step * 32, 0, 0);
            p.right.localRotation = Quaternion.Euler(-step * 32, 0, 0);
        }
    }
}
