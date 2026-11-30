# MHM Plan

House floor plans in centimetres, wall elevations, 3D view and material quantities — Arabic / English.

- Draw rooms by finger or enter them by numbers (rectangle, L-shape, wall-by-wall); smart number input (`1.80` = 180 cm, `180` = 180 cm).
- Corners lettered A, B, C…; walls named from their corners (AB, BC…).
- Windows: right distance `cd1`, left distance `cd2` (lower-case); doors: `CD1` / `CD2` (upper-case). Right + width + left must equal the wall length and ceiling + height + floor the room height — leave one empty and it is computed, otherwise any mismatch is flagged.
- Wall thickness, net vs gross area, per-room ceiling height, non-rectangular rooms, 45°/90° snapping, undo/redo, zoom.
- Quantities (each optional, per room / per wall): floor tiles (waste, pattern, skirting, adhesive, grout), gypsum board (ceiling / chosen walls, layers, profiles, screws, tape, compound, hangers), paint (+primer), wall ceramics, plaster, blocks — with unit prices and total cost.
- PDF report (choose what goes in): summary, plans, 3D pictures, elevations, openings table, quantities and cost; share to WhatsApp.

Builds: GitHub Actions → release `latest` (Android APK, Windows Setup and Portable).
