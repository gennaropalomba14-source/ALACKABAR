# REAL DRIVE WORLD

Installable progressive web app prototype for Android.

## Current prototype
- Interactive world map with OpenStreetMap road tiles and Esri World Imagery satellite layer.
- Place search using OpenStreetMap Nominatim.
- 100-vehicle catalogue (visual placeholder models).
- Three.js driving sandbox with touch controls and first-/third-person camera.
- Realtime multiplayer rooms using the project's Supabase Realtime public channels.
- PWA manifest, globe-and-car icon, and service worker.

## Important limitations
This is an early prototype. The 3D driving scene is a separate sandbox, not yet a road-following simulation on the real map. Vehicle entries are a catalogue and currently share a placeholder 3D model. Multiplayer synchronizes player presence and positions in the prototype; it is not yet a full MMO server-authoritative driving simulation. Satellite coverage and detail vary by location. Map imagery and geocoding are subject to their providers' terms and rate limits.

## Install on Android
Open the GitHub Pages URL in Chrome, then use the browser menu and choose Install app / Add to Home screen when offered. HTTPS hosting is required.
