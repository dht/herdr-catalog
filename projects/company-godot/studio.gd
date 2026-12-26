extends Node3D

const Geometry = preload("res://geometry.gd")
const TEAMS := [Color("64f2ca"), Color("ffc55e"), Color("bda2ff")]
const INK := Color("15233a")
const STEEL := Color("384860")
const WHITE := Color("e6f1f7")
const SPACING := 7.5
const CAPACITY := 20
const POLL_SCRIPT := """
(() => {
  try {
    const data = window.parent.clayCompany
    return data ? JSON.stringify(data) : ""
  } catch (_) { return "" }
})()
"""

var camera := Camera3D.new()
var labels: Array[Label3D] = []
var bodies: Array[Mesh] = []
var foot: Mesh
var shadow: Mesh
var beacon: Mesh
var workers := {}
var fps := Label.new()
var population := Label.new()
var previous_snapshot := ""
var elapsed := 0.0
var animation_time := 0.0
var paused := false
var route := Curve3D.new()
var press := Vector2.ZERO
var selected_name := Label.new()
var next_poll := 0.0
var next_fps := 1.0
var heading := 0.19
var zoom := 1.0

func _ready() -> void:
	var world := WorldEnvironment.new()
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color("101725")
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color("d7e8ff")
	env.ambient_light_energy = 0.68
	world.environment = env
	add_child(world)
	var sun := DirectionalLight3D.new()
	sun.rotation = Vector3(-0.91, -0.62, 0.0)
	sun.light_color = Color("fff0db")
	sun.light_energy = 1.15
	sun.shadow_enabled = true
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
	sun.directional_shadow_max_distance = 52.0
	add_child(sun)
	add_child(camera)
	camera.projection = Camera3D.PROJECTION_ORTHOGONAL
	get_viewport().size_changed.connect(frame)
	frame()
	build_studio()
	# Bake the aisle path by distance to avoid crowds in the corners.
	for i in 81:
		var t := TAU * i / 80
		route.add_point(Vector3(2.80 * tanh(1.65 * sin(t)), 0, 4.03 * tanh(1.65 * cos(t))))
	add_child(selected_name)
	selected_name.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_LEFT)
	selected_name.offset_top = -34
	selected_name.offset_left = 14
	selected_name.add_theme_color_override("font_color", WHITE)
	add_child(fps)
	fps.position = Vector2(14, 10)
	fps.add_theme_color_override("font_color", TEAMS[0])
	fps.text = "— FPS"
	add_child(population)
	population.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	population.set_offsets_preset(Control.PRESET_TOP_RIGHT)
	population.offset_left = -280
	population.offset_right = -14
	population.offset_top = 10
	population.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	population.add_theme_color_override("font_color", WHITE)
	update_company(demo())

func frame() -> void:
	var viewport := get_viewport().get_visible_rect().size
	var target := Vector3(0, 0.75, -0.2)
	camera.position = target + Vector3(30 * sin(heading), 24, 30 * cos(heading))
	camera.look_at(target)
	var width: float = 23.4 * cos(heading) + 11.8 * abs(sin(heading))
	var height: float = 12.4 + 14.5 * abs(sin(heading))
	camera.size = max(height, width * viewport.y / max(1.0, viewport.x)) / zoom

func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseMotion and event.button_mask & MOUSE_BUTTON_MASK_LEFT:
		heading = clampf(heading - event.relative.x * 0.004, -0.65, 0.65)
	elif event is InputEventMouseButton:
		if event.button_index == MOUSE_BUTTON_LEFT:
			if event.pressed:
				press = event.position
			elif press.distance_to(event.position) < 5:
				pick_worker(event.position)
		if not event.pressed:
			return
		if event.double_click:
			heading = 0.19
			zoom = 1.0
		elif event.button_index == MOUSE_BUTTON_WHEEL_UP:
			zoom = minf(zoom * 1.08, 1.8)
		elif event.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			zoom = maxf(zoom / 1.08, 0.8)
	else:
		return
	frame()

func pick_worker(point: Vector2) -> void:
	var radius := maxf(12, get_viewport().get_visible_rect().size.y * 0.55 / camera.size)
	var match_id := ""
	for id in workers:
		var pos: Vector3 = workers[id].root.position + Vector3.UP * 0.77
		var distance := point.distance_to(camera.unproject_position(pos))
		if distance < radius:
			match_id = id
			radius = distance
	if not match_id.is_empty():
		highlight(match_id)
		if OS.has_feature("web"):
			var payload := JSON.stringify({"clayEngine": "godot", "worker": match_id})
			JavaScriptBridge.eval("window.parent.postMessage(%s,location.origin)" % payload, true)

func highlight(id: String) -> void:
	selected_name.text = ""
	for key in workers:
		workers[key].marker.visible = key == id
		if key == id:
			selected_name.text = workers[key].description

func place(parent: Node3D, mesh: Mesh, at := Vector3.ZERO) -> MeshInstance3D:
	var instance := MeshInstance3D.new()
	instance.mesh = mesh
	instance.position = at
	parent.add_child(instance)
	return instance

func caption(at: Vector3, tint: Color, scale_factor: float) -> Label3D:
	var label := Label3D.new()
	label.font_size = 64
	label.pixel_size = scale_factor / 64.0
	label.outline_size = 0
	label.modulate = tint
	label.position = at
	label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	add_child(label)
	return label

func build_studio() -> void:
	var floor_mesh := Geometry.new()
	floor_mesh.box(Vector3(0, -0.66, 0), Vector3(22.65, 0.6, 10.95), INK)
	floor_mesh.box(Vector3(0, -0.36, 0), Vector3(22.8, 0.2, 11.0), STEEL)
	for bay in 3:
		var x := SPACING * (bay - 1)
		var tint: Color = TEAMS[bay]
		var base := Vector3(x, 0, 0)
		for i in range(-3, 4):
			for j in range(-5, 5):
				var tile := STEEL.lerp(tint, 0.12 + 0.025 * ((i+j+10) % 2))
				floor_mesh.box(base + Vector3(i * 1.06, -0.13, j * 1.06 + 0.53),
					Vector3(1.045, 0.26, 1.045), tile)
		floor_mesh.box(base + Vector3(0, -0.11, 5.32), Vector3(7.32, 0.15, 0.12), tint)
		# Backlit sign, acoustic panels and status bars.
		floor_mesh.box(base + Vector3(0, 1.42, -5.1), Vector3(7.38, 2.85, 0.3), INK)
		floor_mesh.box(base + Vector3(0, 2.9, -5.07), Vector3(7.38, 0.1, 0.42), tint)
		for i in range(-6, 7):
			floor_mesh.box(base + Vector3(i * 0.55, 0.66, -4.91),
				Vector3(0.47, 1.15, 0.12), STEEL)
		labels.append(caption(base + Vector3(0, 2.11, -4.72), tint, 0.63))
		for side in [-1, 1]:
			plant(floor_mesh, base + Vector3(side * 3.04, 0, -4.17), tint)
			plant(floor_mesh, base + Vector3(side * 3.04, 0, 4.5), tint)
			for j in 3:
				floor_mesh.box(base + Vector3(side * 3.56, 0.04, 1.35 * j - 1.35),
					Vector3(0.09, 0.08, 1.12), tint)
			desk(floor_mesh, base + Vector3(0, 0, side * 1.1 - 0.1), tint)
		bodies.append(robot(tint))
	place(self, floor_mesh.bake())
	var shoe := Geometry.new()
	shoe.box(Vector3(0, -0.085, 0.045), Vector3(0.20, 0.17, 0.29), INK)
	foot = shoe.bake()
	var disc := Geometry.new()
	disc.drum(Vector3.ZERO, 0.39, 0.008, INK)
	shadow = disc.bake()
	var marker := Geometry.new()
	marker.drum(Vector3.ZERO, 0.025, 0.36, WHITE, 0.25)
	beacon = marker.bake()

func plant(mesh: Geometry, base: Vector3, tint: Color) -> void:
	mesh.drum(base + Vector3.UP * 0.29, 0.28, 0.58, WHITE, 0.39)
	mesh.drum(base + Vector3.UP * 0.59, 0.36, 0.04, INK)
	for i in 5:
		var angle := i * TAU / 5.0
		mesh.orb(base + Vector3(0.19 * sin(angle), 0.8 + 0.07 * i, 0.19 * cos(angle)),
			0.18, 0.60, Color("27897e").lerp(tint, i * 0.10))

func desk(mesh: Geometry, base: Vector3, tint: Color) -> void:
	for side in [-1, 1]:
		mesh.box(base + Vector3(side * 1.4, 0.34, 0), Vector3(0.28, 0.68, 1.2), INK)
	mesh.box(base + Vector3(0, 0.72, 0), Vector3(3.6, 0.14, 1.44), WHITE)
	mesh.box(base + Vector3(0, 0.64, 0.68), Vector3(3.55, 0.055, 0.04), tint)
	for side in [-1, 1]:
		var p := base + Vector3(side * 0.83, 0.8, -0.27)
		mesh.box(p + Vector3.UP * 0.2, Vector3(0.17, 0.4, 0.16), STEEL)
		mesh.box(p + Vector3.UP * 0.6, Vector3(1.32, 0.81, 0.13), INK)
		mesh.box(p + Vector3(0, 0.6, 0.07), Vector3(1.18, 0.68, 0.02), STEEL)
		for i in 4:
			var width: float = 0.3 + 0.18 * ((i + side + 1) % 4)
			mesh.box(p + Vector3(-0.49 + width / 2, 0.8 - i * 0.14, 0.09),
				Vector3(width, 0.055, 0.025), tint if i != 2 else WHITE)
		mesh.box(p + Vector3(0, 0.02, 0.62), Vector3(0.91, 0.055, 0.34), STEEL)

func robot(tint: Color) -> Mesh:
	var body := Geometry.new()
	body.drum(Vector3(0, 0.42, 0), 0.22, 0.41, tint, 0.27)
	body.orb(Vector3(0, 0.82, 0), 0.37, 0.68, WHITE)
	body.box(Vector3(0, 0.83, 0.27), Vector3(0.59, 0.31, 0.18), INK)
	for side in [-1, 1]:
		body.box(Vector3(side * 0.13, 0.84, 0.37), Vector3(0.075, 0.13, 0.04), tint)
		body.orb(Vector3(side * 0.35, 0.82, 0), 0.096, 0.25, tint)
		body.orb(Vector3(side * 0.30, 0.42, 0.04), 0.09, 0.25, WHITE)
	body.drum(Vector3(0, 1.22, 0), 0.023, 0.23, STEEL)
	body.orb(Vector3(0, 1.34, 0), 0.086, 0.17, tint)
	return body.bake()

func demo() -> Dictionary:
	var people := []
	for i in 15:
		people.append({"id": "demo%d" % i, "name": "Bot %02d" % (i+1),
			"role": "Builder", "project": i % 3, "status": "active"})
	return {"projects": ["Design", "Platform", "Research"], "workers": people, "selected": "demo1"}

func spawn_worker(bay: int) -> Dictionary:
	var root := Node3D.new()
	add_child(root)
	place(root, shadow, Vector3.UP * 0.012)
	var bot := place(root, bodies[bay])
	var left := place(root, foot, Vector3(-0.13, 0.22, 0))
	var right := place(root, foot, Vector3(0.13, 0.22, 0))
	var marker := place(root, beacon, Vector3.UP * 1.8)
	return {"root": root, "bot": bot, "left": left, "right": right, "marker": marker}

func update_company(state: Dictionary) -> void:
	paused = state.get("paused", false)
	var teams: Array = [[], [], []]
	var selected := str(state.get("selected", ""))
	for worker in state.workers:
		var index := int(worker.project)
		if index < 0 or index >= teams.size():
			continue
		if str(worker.id) == selected and teams[index].size() >= CAPACITY:
			teams[index].push_front(worker)
		else:
			teams[index].append(worker)
	var present := {}
	for bay in teams.size():
		var total: int = teams[bay].size()
		var title := str(state.projects[bay]) if bay < state.projects.size() else "Studio"
		labels[bay].text = "%s   /   %02d" % [title.left(14), total]
		var visible_count := mini(total, CAPACITY)
		for i in visible_count:
			var person: Dictionary = teams[bay][i]
			var id := str(person.id)
			present[id] = true
			if not workers.has(id):
				workers[id] = spawn_worker(bay)
			var item: Dictionary = workers[id]
			item.bay = bay
			item.bot.mesh = bodies[bay]
			item.description = "%s   ·   %s   ·   %s" % [person.name, person.role, person.status]
			item.phase = TAU * i / visible_count
	for id in workers.keys():
		if not present.has(id):
			workers[id].root.queue_free()
			workers.erase(id)
	highlight(selected)
	population.text = "%d workers" % state.workers.size()
	if workers.size() != state.workers.size():
		population.text += "   ·   %d shown" % workers.size()

func _process(delta: float) -> void:
	elapsed += delta
	if OS.has_feature("web") and elapsed >= next_poll:
		next_poll = elapsed + 0.5
		var snapshot = JavaScriptBridge.eval(POLL_SCRIPT, true)
		if snapshot is String and not snapshot.is_empty() and snapshot != previous_snapshot:
			previous_snapshot = snapshot
			var state = JSON.parse_string(snapshot)
			if state is Dictionary and state.get("projects") is Array and state.get("workers") is Array:
				update_company(state)
	if elapsed >= next_fps:
		next_fps = elapsed + 1.0
		var rate := int(Engine.get_frames_per_second())
		fps.text = "%d FPS" % rate
		if OS.has_feature("web"):
			JavaScriptBridge.eval("window.parent.postMessage({clayEngine:'godot',fps:%d},location.origin)" % rate, true)
	if not paused:
		animation_time += delta
	for item in workers.values():
		var t: float = item.phase + animation_time * 0.35 + item.bay * 0.42
		var step := sin(10.0 * animation_time + 7.0 * t)
		# Rounded rectangular route through the clear aisles around the desks.
		item.root.position = route.sample_baked(fposmod(t, TAU) * route.get_baked_length() / TAU)
		item.root.position.x += SPACING * (item.bay - 1)
		item.bot.rotation.y = 0.68 * cos(t) + 0.15
		item.bot.position.y = 0.042 * absf(step)
		item.left.rotation.x = step * 0.74
		item.right.rotation.x = -step * 0.74
		item.marker.position.y = 1.87 + 0.09 * sin(4.0 * animation_time)
