"""
merge_scene.py - put several already-animated character GLBs into ONE scene and export one animated GLB.
Run with Blender:  blender --background --python merge_scene.py -- out.glb a.glb:-0.7 b.glb:0.7
(each input is  <path>:<x offset in metres>)
"""
import sys
import bpy

args = sys.argv[sys.argv.index("--") + 1:]
out = args[0]
inputs = []
for a in args[1:]:
    path, _, x = a.rpartition(":")
    inputs.append((path, float(x)))

bpy.ops.wm.read_factory_settings(use_empty=True)
for i, (path, x) in enumerate(inputs):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    roots = [o for o in new if o.parent is None or o.parent not in new]
    for o in roots:
        o.location.x += x
    for o in new:
        if o.animation_data and o.animation_data.action:
            o.animation_data.action.name = f"Person{i + 1}_{o.animation_data.action.name}"
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animations=True,
                          export_animation_mode='ACTIVE_ACTIONS', export_apply=False)
print("Merged scene written to", out)