extends SceneTree

func _initialize() -> void:
	check.call_deferred()

func check() -> void:
	var studio := preload("res://studio.tscn").instantiate()
	root.add_child(studio)
	await process_frame
	assert(studio.workers.size() == 15)
	for count in [10, 20, 50]:
		var people := []
		for i in count:
			people.append({"id": str(i), "project": i % 3, "role": "Builder",
				"name": "Bot%d" % i, "status": "working"})
		var data := {"workers": people, "projects": ["One", "Two", "Three"], "selected": "0"}
		studio.update_company(data)
		assert(studio.workers.size() == count)
		assert(studio.workers["0"].marker.visible)
		studio._process(0.1)
		var start: Vector3 = studio.workers["0"].root.position
		studio._process(0.1)
		var moved: Vector3 = studio.workers["0"].root.position
		assert(start.distance_to(moved) > 0.01)
		data.paused = true
		studio.update_company(data)
		studio._process(0.1)
		assert(studio.workers["0"].root.position == moved)
		var pos: Vector3 = studio.workers["1"].root.position
		studio.pick_worker(studio.camera.unproject_position(pos + Vector3.UP * 0.77))
		assert(studio.workers["1"].marker.visible)
		for worker in people:
			worker.project = 0
		data.selected = str(count - 1)
		studio.update_company(data)
		assert(studio.workers.size() == mini(count, studio.CAPACITY))
		assert(studio.workers[data.selected].marker.visible)
		assert(studio.labels[0].text.ends_with(str(count)))
		await process_frame
	studio.update_company({"workers": [], "projects": []})
	assert(studio.workers.is_empty())
	print("Clay Studio smoke checks passed")
	quit()
