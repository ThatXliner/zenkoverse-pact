# Credits

Every third-party asset in `public/assets/` is listed here with its source and license. `tools/build-assets.mjs` compresses them from the raw downloads (meshopt for geometry) and writes this file.

| Asset | Author | License | Source | Used for |
| --- | --- | --- | --- | --- |
| Universal Base Characters (Standard) | Quaternius | CC0 1.0 | https://quaternius.com/packs/universalbasecharacters.html | The rigged human with finger bones behind every character: the first-person arms and hands, the player and the enemies. Drawn cel-shaded at runtime with flat fills and an ink hull; its skin textures are not used. The suit, sleeve and cuff are generated from the skin mesh by tools/human.mjs. |
| Universal Animation Library (Standard) | Quaternius | CC0 1.0 | https://quaternius.com/packs/universalanimationlibrary.html | Locomotion, jump, hit, death and casting clips, retargeted onto the base character by bone name. |
| City Kit (Suburban) | Kenney | CC0 1.0 | https://kenney.nl/assets/city-kit-suburban | Planters in the courtyard. |
| Food Kit | Kenney | CC0 1.0 | https://kenney.nl/assets/food-kit | Barrels, a steamer and a pot: things for the Techniques to throw. |
| Furniture Kit | Kenney | CC0 1.0 | https://kenney.nl/assets/furniture-kit | The training hall's furniture, benches, cardboard boxes, stools, chairs and the coat-rack training dummies. |
| KayKit City Builder Bits 1.0 | Kay Lousberg | CC0 1.0 | https://github.com/KayKit-Game-Assets/KayKit-City-Builder-Bits-1.0 | Crates. |
| Impact Sounds | Kenney | CC0 1.0 | https://kenney.nl/assets/impact-sounds | Footsteps on stone, wood and grass, and the physical layer of every hit, catch and landing. |
| Interface Sounds | Kenney | CC0 1.0 | https://kenney.nl/assets/interface-sounds | Menu, Workshop, toast and drill feedback. |
| Digital Audio | Kenney | CC0 1.0 | https://kenney.nl/assets/digital-audio | Technique layers. |
| RPG Audio | Kenney | CC0 1.0 | https://kenney.nl/assets/rpg-audio | Gravel and sand footsteps, cloth swishes under the hand signs and swings, the hall's creaking boards, the Workshop's pages, Shift's cut. |
| "Senbazuru" | Kevin MacLeod | CC BY 4.0 | https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100821 | Music. The title screen. |
| "Ishikari Lore" | Kevin MacLeod | CC BY 4.0 | https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100192 | Music. The compound and the hall. |
| "Borealis" | Scott Buckley | CC BY 4.0 | https://www.scottbuckley.com.au/library/borealis/ | Music. The valley outside the walls (the first part, faded out). |
| "Shadows and Dust" | Scott Buckley | CC BY 4.0 | https://www.scottbuckley.com.au/library/shadows-and-dust/ | Music. The pass road (the first part, faded out). |
| "Tears in Rain" | Scott Buckley | CC BY 4.0 | https://www.scottbuckley.com.au/library/tears-in-rain/ | Music. The outskirts (the first part, faded out). |
| "Origami" | Scott Buckley | CC BY 4.0 | https://www.scottbuckley.com.au/library/origami/ | Music. The city of Shinonome. |
| "Blackmoor Ninjas (No Vocals)" | Matthew Pablo | CC BY 3.0 | https://opengameart.org/content/blackmoor-ninjas-battle-theme | Music. Fights, the ward and the rooftop trial. |
| "Mountain Emperor" | Kevin MacLeod | CC BY 4.0 | https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1700012 | Music. The Aura Clash; it opens up and swells with each exchange. |
| binaural-birds-06-05-2013.flac | dwareing | CC0 1.0 | https://freesound.org/people/dwareing/sounds/187769/ | Ambience. The walled yard: evening birds in the trees. |
| House Room Tone | aleclubin | CC0 1.0 | https://freesound.org/people/aleclubin/sounds/641306/ | Ambience. The hall's room tone. |
| Wheat in the Wind | bdvictor | CC0 1.0 | https://freesound.org/people/bdvictor/sounds/240914/ | Ambience. The valley meadow: wind through the grass. |
| Wind blowing in the bush on the top of Kitt Peak mountain | felix.blume | CC0 1.0 | https://freesound.org/people/felix.blume/sounds/135193/ | Ambience. The mountain pass: high wind in the scrub. |
| Japan_Yukinoura_Bamboo_Forest_and_Road_.wav | RutgerMuller | CC0 1.0 | https://freesound.org/people/RutgerMuller/sounds/368823/ | Ambience. The outskirts: bamboo and a country road. |
| busy_tokyo_street_evening_rush_3waves_120.wav | markystar | CC0 1.0 | https://freesound.org/people/markystar/sounds/75271/ | Ambience. The city: a Tokyo street at the evening rush. |
| Gentle Stream Natural Stream Sound | BurghRecords | CC0 1.0 | https://freesound.org/people/BurghRecords/sounds/446019/ | Ambience. The valley's stream and the pass's creek, placed at their nearest stretch. |
| Waterfall | nsmusic | CC0 1.0 | https://freesound.org/people/nsmusic/sounds/321886/ | Ambience. The falls at the north cliff, placed where the water lands. |

Every recording in `public/assets/audio/sounds.pack`, by the Kenney pack (CC0 1.0) it comes from. Each is transcoded to mono Opus and kept under its original name:

- Impact Sounds (https://kenney.nl/assets/impact-sounds): footstep_concrete_000, footstep_concrete_001, footstep_concrete_002, footstep_concrete_003, footstep_concrete_004, footstep_wood_000, footstep_wood_001, footstep_wood_002, footstep_wood_003, footstep_wood_004, footstep_grass_000, footstep_grass_001, footstep_grass_002, footstep_grass_003, footstep_grass_004, footstep_snow_000, footstep_snow_001, footstep_snow_002, impactPunch_heavy_000, impactPunch_heavy_001, impactPunch_heavy_002, impactPunch_medium_000, impactPunch_medium_001, impactPunch_medium_002, impactSoft_heavy_000, impactSoft_heavy_001, impactSoft_heavy_002, impactSoft_medium_000, impactSoft_medium_001, impactSoft_medium_002, impactGeneric_light_000, impactGeneric_light_001, impactGeneric_light_002, impactMetal_heavy_000, impactMetal_heavy_001, impactMetal_medium_000, impactMetal_light_000, impactMetal_light_001, impactGlass_heavy_000, impactGlass_heavy_001, impactGlass_heavy_002, impactGlass_medium_000, impactGlass_medium_001, impactGlass_light_000, impactGlass_light_001, impactGlass_light_002, impactWood_heavy_000, impactWood_heavy_001, impactWood_medium_000, impactWood_medium_001, impactWood_light_000, impactWood_light_001, impactPlank_medium_000, impactPlank_medium_001, impactBell_heavy_000, impactBell_heavy_001, impactBell_heavy_002, impactPlate_heavy_000, impactPlate_heavy_001, impactMining_000, impactMining_001, impactMining_002.
- RPG Audio (https://kenney.nl/assets/rpg-audio): footstep00, footstep01, footstep02, footstep03, footstep04, footstep05, cloth1, cloth2, cloth3, cloth4, knifeSlice, knifeSlice2, creak1, creak2, creak3, bookFlip1, bookFlip2, bookPlace1, beltHandle1, drawKnife1.
- Interface Sounds (https://kenney.nl/assets/interface-sounds): click_002, click_003, select_001, select_002, select_003, confirmation_001, confirmation_002, error_004, error_006, open_001, close_001, tick_001, tick_002, question_002, glass_002, pluck_001, bong_001, glitch_001, switch_002.
- Digital Audio (https://kenney.nl/assets/digital-audio): phaseJump3, powerUp9, zapTwoTone, lowDown, spaceTrash1.

The music, as its licenses ask to be credited:

- "Senbazuru" by Kevin MacLeod (https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100821), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Level-matched for the game.
- "Ishikari Lore" by Kevin MacLeod (https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100192), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Level-matched for the game.
- "Borealis" by Scott Buckley (https://www.scottbuckley.com.au/library/borealis/), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Cut to length and faded out; level-matched for the game.
- "Shadows and Dust" by Scott Buckley (https://www.scottbuckley.com.au/library/shadows-and-dust/), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Cut to length and faded out; level-matched for the game.
- "Tears in Rain" by Scott Buckley (https://www.scottbuckley.com.au/library/tears-in-rain/), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Cut to length and faded out; level-matched for the game.
- "Origami" by Scott Buckley (https://www.scottbuckley.com.au/library/origami/), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Level-matched for the game.
- "Blackmoor Ninjas (No Vocals)" by Matthew Pablo (https://opengameart.org/content/blackmoor-ninjas-battle-theme), licensed under CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/). Level-matched for the game.
- "Mountain Emperor" by Kevin MacLeod (https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1700012), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Level-matched for the game.

The music and the ambience are level-matched by `tools/score.mjs`: music at -18 LUFS integrated, the place beds at -24 LUFS and the placed water at -20 LUFS, each with a true peak at most -1.5 dBTP.

Typography is loaded from Google Fonts under the SIL Open Font License: Shippori Mincho B1, Zen Kaku Gothic New, Inter, and Yuji Syuku (the brush lettering).

The compound itself (walls, hall, roofs, stair, bridge, ring, pond, lanterns, trees and hills), the cel-shading materials, the ink line effect, the sky, the ice, aura and shock-ring effects, the generated clothing shells, the hand poses and gestures, all UI, and every synthesized sound (the pond lapping, the far temple bell, the taiko that strike each exchange of an Aura Clash, and the whooshes, risers, booms and shimmers layered into the Techniques, src/audio) are original to this repository.
