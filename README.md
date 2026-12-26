# ScreenBench

Runs BeamNG.drive in-car HTML screens in a browser, with a fake car behind them. Load a car mod and click the screens the way you would in game.

It runs the mod's own vehicle Lua, reads its touch zones and builds buttons from the mod's own controls.

## Put it on GitHub Pages

1. Make a repo and upload everything in this folder to it.
2. In the repo, go to Settings, then Pages. Pick "Deploy from a branch", choose `main` and `/ (root)`, and save.
3. Open the address it gives you and drop a mod zip on the page.

Don't upload mods or BeamNG's own files to the repo. The tool doesn't need them there.

## Run it on your own PC

It needs a web server, because browsers block this kind of page when you double-click the file. With Python installed, run `python -m http.server` in this folder and open http://localhost:8000.

## Editing a screen live

Click "Choose folder" and pick an unpacked mod. When you save a page, style or SVG, the screen reloads. When you save Lua or jbeam, the car restarts. This needs Chrome or Edge.

## What isn't real

- The car. Speed, revs, temperatures and so on come from the sliders.
- Cameras, parking sensors and anything else that needs the 3D world.
- Music. It plays three made-up songs, silently.
- BeamNG's own shared code. The tool has small stand-ins for the common parts. If a mod needs more, load the game's `ui` or `lua` files with "Load more files".

Third-party licences are in `vendor/LICENSES.txt`.
