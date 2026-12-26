extends RefCounted

# Bake the parts of each prop into a single vertex-colored mesh. Workers
# share these meshes so headcount changes don't rebuild the studio.
var surface := SurfaceTool.new()
var count := 0

func _init() -> void:
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)

func part(shape: PrimitiveMesh, center: Vector3, tint: Color, rotation := Vector3.ZERO) -> void:
	var arrays := shape.get_mesh_arrays()
	var vertices: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var normals: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	var basis := Basis.from_euler(rotation)
	surface.set_color(tint)
	for i in vertices.size():
		surface.set_normal(basis * normals[i])
		surface.add_vertex(center + basis * vertices[i])
	for index in arrays[Mesh.ARRAY_INDEX]:
		surface.add_index(count + index)
	count += vertices.size()

func box(center: Vector3, size: Vector3, tint: Color, rotation := Vector3.ZERO) -> void:
	var shape := BoxMesh.new()
	shape.size = size
	part(shape, center, tint, rotation)

func drum(center: Vector3, radius: float, height: float, tint: Color, top := -1.0) -> void:
	var shape := CylinderMesh.new()
	shape.radial_segments = 16
	shape.rings = 0
	shape.bottom_radius = radius
	shape.top_radius = radius if top < 0 else top
	shape.height = height
	part(shape, center, tint)

func orb(center: Vector3, radius: float, height: float, tint: Color) -> void:
	var shape := SphereMesh.new()
	shape.radial_segments = 12
	shape.rings = 6
	shape.height = height
	shape.radius = radius
	part(shape, center, tint)

func bake() -> ArrayMesh:
	var paint := StandardMaterial3D.new()
	paint.vertex_color_use_as_albedo = true
	paint.vertex_color_is_srgb = true
	paint.roughness = 0.82
	surface.set_material(paint)
	return surface.commit()
