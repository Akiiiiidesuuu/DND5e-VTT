# Changelog

All notable changes to **秘境桌台 · Arcane Table (D&D 5e VTT)** are documented in this file.

## [1.0.0] - 2027-01-02

### Public Release Hardening & Operations
- **Room Security & Anti-Spoiler DM Lock**: Room creators automatically lock the DM role (`dmClientId`) to prevent accidental or unauthorized DM joins; optional **Room Passcode** and **Co-DM Passcode** supported in Lobby and DM Room Settings.
- **One-Click Solo Sandbox Demo**: New Lobby button instantly launches a DM sandbox room preloaded with *翡翠林道伏击战* battle map, tokens, and a sample fighter hero.
- **Server Disk Auto-Persistence & TTL Pruning**: Active rooms atomically persist to `data/rooms/<roomCode>.json` with graceful shutdown flush, automatic recovery on restart, and idle-room TTL cleanup (configurable via `.env`).
- **Public Deployment Hardening**: Added HTTP security headers, configurable `CORS_ORIGIN`, per-socket burst rate limiting, enhanced `/api/health` metrics, `Dockerfile`, `docker-compose.yml`, Windows 1-click `start-vtt.bat`, GitHub Actions CI, React `ErrorBoundary` with local backup export, live reconnect status banner, route/modal code splitting, custom D20 SVG favicon, MIT License, and official SRD 5.1 CC-BY-4.0 attribution (`SRD_LICENSE.md`).

### D&D 5e (SRD) Full Automation & VTT Suite
- **3-Column Desktop Workbench**: Resizable/collapsible Left (Members, Initiative, Combat Controls), Center (2D Battle Map, Character Sheet, DM Module Console, BG3-style Combat Turn Dock), and Right (Dice/Adventure Log, Handout Bag, Offline Web Audio SFX Engine).
- **2D Battle Map & Tactical Rules**: 4-state Faction & Neutral Provocation workflow, Tactical Walls & Clickable Doors, Secret Map Traps, Fog of War with Auto-Reveal Vision, Difficult Terrain, Dynamic Lighting & 3D Elevation/Falling, Mounted Combat (PHB p.198), Freehand Drawings, 5 AoE/Ruler Shapes, and 71 SRD Monsters (CR 0–21).
- **Full 5e Combat & Spellcasting**: Two-step Attack-vs-AC & Save-First AoE resolution, Advantage/Disadvantage & Flanking, Concentration links & damage prompts, Global Reaction Overlay (Shield, Absorb Elements, Hellish Rebuke, Counterspell, Feather Fall, Shield Master Evade, Monster Parry, Uncanny Dodge, Deflect Missiles, Riposte, Sentinel, Protection), Persistent Hazard Zones & Force Walls (`Wall of Force`, `Forcecage`, `Pass without Trace`), Wand/Staff Charge Casting, and Boss Legendary Resistances / Legendary Actions / Lair Actions.
- **Character Builder, Level-Up & Multiclassing**: Standard Array / 27-Point Buy / 4d6 drop lowest, 12 SRD classes with starter equipment, DM-controlled Level-Up Wizard with PHB p.163/165 Multiclassing & combined spell slot calculation, separated Equipment & Backpack, Spell Scrolls (DMG p.200), Variant Encumbrance & Underwater Combat house rules, and full Short/Long Rest & Death Saves.
- **DM Module Console & Party Hub**: JSON Module Import/Export with React Flow Story Branching, 1-click Scene/Map/Token/Initiative staging, DM Toolbox (Encounter CR Calculator, Loot Split, Group/Blind/Contested Checks, Game Clock, Offline Ambient Audio, 5e Reference Screen), Merchant Shops & Loot Chests, Party Quest Journal, Known NPC Directory, and Live Session Recap MVP Export (Markdown / HTML).
