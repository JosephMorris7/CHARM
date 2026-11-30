"""
export_character_preview.py
----------------------------
Small headless Blender script: imports one character .fbx and exports it as
a plain (un-animated, T-pose) .glb - just enough for a browser 3D viewer to
show what the character actually looks like before you pick it.

This is separate from retarget_headless.py, which handles the full
motion-retargeting export. This script only needs to run ONCE per character
(the result gets cached by app.py) - it's not part of the video pipeline.

Run via:
    blender --background --python export_character_preview.py -- \
        --character characters/robot/robot.fbx \
        --output outputs/preview_robot.glb
"""

import bpy
import sys
import os
import argparse


def parse_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--character", required=True)
    parser.add_argument("--output", required=True)
    return parser.parse_args(argv)


def clear_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for block in list(bpy.data.meshes):
        if block.users == 0:
            bpy.data.meshes.remove(block)


def main():
    args = parse_args()

    print(f"Clearing scene and importing {args.character} ...")
    clear_scene()
    if args.character.lower().endswith((".glb", ".gltf")):
        bpy.ops.import_scene.gltf(filepath=args.character)
    else:
        bpy.ops.import_scene.fbx(filepath=args.character)

    os.makedirs(os.path.dirname(args.output) or ".", exist_ok=True)
    print(f"Exporting preview GLB to {args.output} ...")
    bpy.ops.export_scene.gltf(
        filepath=args.output,
        export_format='GLB',
        export_animations=False,
        export_apply=True,
    )
    print("DONE.")


main()