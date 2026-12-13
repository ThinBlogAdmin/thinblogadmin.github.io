# Canopy structure study

Interactive 3D visualization of a cable-supported dome. This is an illustrative preview, not a structural design or safety assessment.

## Run

Requires Node.js 20.19+ or 22.12+. From this directory:

```powershell
npm.cmd install
npm.cmd run dev
```

Open the local address printed by Vite. Drag to orbit and scroll to zoom. Adjust the visible controls to explore the geometry, cable shape, lighting and landscape. Red hangers indicate an invalid assumed hanger in this preview.

The initial settings match the model configured in the original viewer when this site was created. Reset restores those settings. Save and load preserve the available settings as JSON; unavailable options in older files use the fixed defaults.

## Interior and drone views

Use **Explore → View mode** to switch between the orbit overview, first-person view and drone view. In first person, click the 3D viewport, drag to look and use WASD or arrow keys to move. The ground, dome edge, poles and simplified landscape obstacles restrict movement, but this is not complete collision physics.

The drone follows a scripted circular path. Choose its radius, altitude and duration, then use **Play** or **Record WebM**. Recording is real-time, captures the 3D viewport without interface overlays or audio, and requires a browser supporting `MediaRecorder` and canvas capture. **Stop**, changing the model, changing the path or switching view cancels an active recording and discards the incomplete file. Performance and frame rate depend on the browser and hardware.

Flight clearance checks sample the dome, poles, cables, hangers and simplified landscape obstacles. These checks are approximate and do not guarantee a collision-free path or model drone dynamics.

Lighting and the procedural landscape are illustrative. Shadows are approximate; transparent roofing does not simulate physical light transmission, and thin cables do not cast realistic shadows.

## Preview limitations

Each pair of poles is connected by cables continuing to ground anchors. The preview approximates cable shapes from fixed supports, a prescribed horizontal tension, cable weight and an equal share of roof load per hanger. The dome shape is fixed. It does not assess structural safety, account for horizontal equilibrium or represent a complete physical model. Its load and tension values are illustrative; real designs require qualified engineering analysis.

For checks:

```powershell
npm.cmd test
npm.cmd run build
```
