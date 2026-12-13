# Canopy structure study

Interactive 3D visualization and **preliminary static simulation** of a cable-supported dome. This is not a structural design, a complete physical simulation, or a safety assessment.

The initial settings match the model configured in the original viewer when this site was created. Reset restores those settings.

## Run

Requires Node.js 20.19+ or 22.12+. From this directory:

```powershell
npm.cmd install
npm.cmd run dev
```

Open the local address printed by Vite. Drag to orbit and scroll to zoom. Change the geometry and loads, then select **Run simulation**. The initial view is a geometric preview, not the simulation. Changing any physical input invalidates the previous result; run again to recalculate.

The deformation display scale exaggerates displacements visually without changing reported values. Exaggeration can make elements appear to intersect. Red hangers in a converged simulation are slack; in the preview they indicate an invalid assumed hanger. Save/load preserves settings as JSON, including files saved by the earlier version. Export saves the viewport as a PNG.

## Interior and drone views

Use **Explore → View mode** to switch between the orbit overview, first-person view and drone view. In first person, click the 3D viewport, drag to look and use WASD or arrow keys to move; walking speed is adjustable. The ground, dome edge, poles and simplified landscape obstacles restrict movement. This is not a full collision or walking-physics simulation.

The drone follows a scripted circular path. Choose its radius, altitude and duration, then use **Play** or **Record WebM**. Recording is real-time, captures the 3D viewport without interface overlays or audio, and requires a browser supporting `MediaRecorder` and canvas capture. **Stop**, changing the model, changing the path or switching view cancels an active recording and discards the incomplete file. Performance and frame rate depend on the browser and hardware.

Before a flight, the app checks the path against the sampled dome, modeled pole and cable segments, hangers, and simplified landscape obstacles. These are approximate clearance checks, not a guarantee of collision-free flight; they do not model drone dynamics or the loose shape of slack cables. Adjust the flight radius or altitude if a path is blocked. First-person and drone views use the current preview or converged result at 1× deformation; the orbit view retains its separate exaggeration control.

Time of day, dome opacity, haze, landscape density and interior light intensity are visual controls and do not change structural loads or analysis. The procedural landscape and lighting are illustrative. Shadows are approximate; transparent roofing does not simulate physical light transmission, and thin cables do not cast realistic shadows. The scene is not a photorealistic lighting or environmental simulation.

Main cables and hangers have independent material selectors. **Custom** uses manually entered cable self-weight and axial rigidity `EA`, and constant hanger stiffness; its strength is not checked. The steel and carbon-fibre composite presets use adjustable **effective solid-equivalent** diameters; these are not necessarily the outside diameters of stranded ropes.

| Illustrative preset | Density | Effective modulus | Assumed tensile strength |
| --- | ---: | ---: | ---: |
| Steel | 7,850 kg/m³ | 160 GPa | 1,570 MPa |
| Carbon-fibre composite | 1,600 kg/m³ | 150 GPa | 1,400 MPa |

These are rough illustrative inputs, not product specifications. Rope construction, fibre orientation, resin, packing and manufacturing change actual properties. As examples, [Fatzer](https://www.fatzer.com/en/structural-ropes/engineering-data) lists 160 GPa for certain steel structural ropes, and [Tokyo Rope](https://tokyorope-intl.co.jp/cfcc/cfcc.html) lists 150 GPa and a 1,400–2,100 MPa tensile-strength range for some carbon-fibre composite cables. A 1,570 MPa steel wire grade is listed in this [wire-rope overview](https://sesteelpipe.com/steel-wire-rope-specifications-breaking-strength-chart-selection-guide/), but wire grade alone is not the breaking strength of a complete rope. Density values are generic assumptions.

The main-cable preset computes `density × effective area × gravity` as the uniform load per horizontal metre, and axial rigidity as `E × effective area`. The hanger preset computes each hanger's stiffness as `EA / unstretched length` and estimates its self-weight from density, area and unstretched length. Its weight is approximated by equal downward point loads at its two ends, including when slack; hanger curvature and weight distribution are not modeled. Custom hangers have no modeled self-weight.

For preset materials, the result compares peak modeled force divided by effective area with `assumed tensile strength / strength safety factor`. The displayed utilization is nominal stress divided by that assumed limit. Strength and factor are adjustable; the default factor of 2 is an arbitrary illustration, **not an engineering recommendation**. Custom materials are explicitly marked unassessed. A result within the assumed limit is not proof of safety: the check excludes connectors, fatigue, creep, load combinations, construction stages and many other failure modes. If the limit is exceeded, the solver still extrapolates the elastic law and does not simulate rupture or redistribution. The default sizes and loads may be physically infeasible.

For checks:

```powershell
npm.cmd test
npm.cmd run build
```

## Static model

All values are illustrative. The following is a deliberately simplified model:

- The dome edge is fixed at ground level. Pole tops and cable ground anchors are fixed. Cables run between pairs of poles and continue to ground anchors; each of the three spans is independent.
- The reference cable geometry is calculated from prescribed initial horizontal tension and uniform self-weight per horizontal metre. Each segment's unstretched length is derived from that reference geometry, initial tension and `EA`. In the simulation, tension-only elastic segments change length and force as their nodes move vertically. Horizontal positions are fixed, so the model imposes horizontal restraints at the discretized nodes and does **not** solve horizontal force equilibrium; the initial horizontal tension can change under load. Cable compatibility across pole saddles is not modeled.
- The membrane option models **vertical displacement only**, using a coarse triangular mesh and uniform, prescribed isotropic in-plane tension. Its stiffness is the small-deflection, projected-plane membrane approximation, not a nonlinear shell or fabric material law. The curved reference shape is assumed to have already been brought into equilibrium; the forces and form-finding required to establish it are not modeled.
- The rigid option represents a perfectly immovable dome with a fixed perimeter. Its roof load is carried by that fixed support, not redistributed to hangers. It does not represent a deformable shell.
- Hangers are vertical, linear elastic, tension-only springs. Their initial force and stiffness determine their reference unstretched length. They connect each cable to an interpolated point on the roof mesh, with equal and opposite incremental forces. A hanger can go slack but cannot push. Initial hanger prestress is applied as a load to the reference state.
- Roof load is vertical pressure per unit projected plan area, distributed to mesh nodes. Cable and roof displacements are coupled through the hangers; unlike the preview, the simulation does not split the roof load equally among them.
- An active-set, preconditioned iterative solver minimizes the vertical potential energy. A result is shown only when the maximum nodal force residual divided by the greater of 1 kN, maximum applied nodal load or initial hanger force is at most `1e-5`. It reports a failure if it cannot converge.

The displayed maximum cable tension is the peak axial force among modeled segments. Collision checks are sampled and can miss intersections between points. The mesh is coarse and its discretization error is not estimated. The model omits horizontal displacement and equilibrium, saddle compatibility, pole deformation and buckling, membrane material stiffness and wrinkling, foundation capacity, wind, snow, dynamics, construction and load combinations. Cable length changes are nonlinear in vertical displacement, but the roof remains a linearized model. It does not model contact or verify structural stability. Large deformations invalidate the small-deflection assumptions; a warning is shown when vertical roof displacement exceeds 10% of the dome rise, but smaller displacements are not guaranteed accurate.

The equations have focused analytical checks, but this implementation has **not** been independently verified or validated against an engineering solver. A real design requires appropriate nonlinear structural analysis, independently validated models and qualified engineering review.
