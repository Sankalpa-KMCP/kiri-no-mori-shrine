# Kiri-no-Mori Shrine (霧の森神社)

A free-roaming 3D Japanese mountain shrine and misty forest environment built with **Three.js**, **TypeScript**, and **Vite**.

## Features

- **Environment & Landmarks**: Sculpted mountainside terrain, Grand Entrance Torii, curved pathway of 14 Senbon Torii gates, weathered mossy granite staircase, arched vermilion wooden bridge (`Taikobashi`), tranquil koi pond with lily pads and swimming koi fish, carved mossy stone lanterns (`tōrō`), and a traditional wooden Haiden shrine pavilion with a curved dark-tiled `irimoya` roof, timber rafters, veranda, hanging bronze `suzu` bell, `saisen-bako`, and braided `shimenawa` with `shide`.
- **Procedural PBR & Custom Shaders**: Procedural albedo, normal, roughness, and AO textures for mossy granite, weathered vermilion lacquer, dark cedar timber, roof tiles, bamboo, and bark; custom GLSL shaders for animated Fresnel pond water and wind-swaying grass, ferns, bamboo, and foliage.
- **Atmosphere & Lighting**: Physical atmospheric sky dome with **Misty Dawn**, **Golden Hour**, and **Blue-Hour Twilight** presets, height-based drifting mountain mist, volumetric sunbeams, pooled dynamic lantern lights, and post-processing (Cavity Ambient Occlusion, UnrealBloom, ACES Filmic tone mapping).
- **Exploration, Mobile Controls & Audio**: First-Person walking with stair/bridge height following and collisions, Free-Fly / Photo Mode, 5 scenic camera viewpoints (`1`–`5`), full-screen mobile landscape mode with floating 360° analog virtual joystick and simultaneous multi-touch look, collapsible HUD (`H`), and procedural Web Audio ambient soundscape (`M`).

## Run Locally

```bash
npm install
npm run dev
```

## Build for Production

```bash
npm run build
npm start
```
