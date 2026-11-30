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
| Impact Sounds | Kenney | CC0 1.0 | https://kenney.nl/assets/impact-sounds | Props knocked about (wood, metal, planks), glass and bells under the aura and the clashes, plates and soft thuds under a few Technique beats. |
| Interface Sounds | Kenney | CC0 1.0 | https://kenney.nl/assets/interface-sounds | Menu, Workshop, toast and drill feedback. |
| Digital Audio | Kenney | CC0 1.0 | https://kenney.nl/assets/digital-audio | The drills' and defeat stings, Kuroda's fuel. |
| RPG Audio | Kenney | CC0 1.0 | https://kenney.nl/assets/rpg-audio | Shift's and Tension's blade cuts, the Workshop's pages. |
| Field and foley recordings (listed below) | Freesound contributors | CC0 1.0 | https://freesound.org | Footsteps on every surface, cloth, landings and falls, punches, blocks and whooshes, and the physical layer under every Technique: ice, sparks and arcs, fire and gas, rope, metal, air. |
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

- Impact Sounds (https://kenney.nl/assets/impact-sounds): impactSoft_medium_000, impactSoft_medium_001, impactSoft_medium_002, impactMetal_heavy_000, impactMetal_heavy_001, impactMetal_medium_000, impactMetal_light_000, impactMetal_light_001, impactGlass_heavy_000, impactGlass_heavy_001, impactGlass_heavy_002, impactGlass_light_000, impactGlass_light_001, impactGlass_light_002, impactWood_heavy_000, impactWood_heavy_001, impactWood_medium_000, impactWood_medium_001, impactWood_light_000, impactWood_light_001, impactPlank_medium_000, impactPlank_medium_001, impactBell_heavy_000, impactBell_heavy_001, impactBell_heavy_002, impactPlate_heavy_000, impactPlate_heavy_001.
- RPG Audio (https://kenney.nl/assets/rpg-audio): knifeSlice, knifeSlice2, bookFlip1, bookFlip2, bookPlace1, drawKnife1.
- Interface Sounds (https://kenney.nl/assets/interface-sounds): click_002, click_003, select_001, select_002, select_003, confirmation_001, confirmation_002, error_004, error_006, open_001, close_001, tick_001, tick_002, question_002, glass_002, pluck_001, bong_001, glitch_001, switch_002.
- Digital Audio (https://kenney.nl/assets/digital-audio): powerUp9, lowDown, spaceTrash1.

The recordings below, from Freesound, are cut into takes by `tools/sound-pack.mjs`, levelled so each group's median take peaks at -18 LUFS (momentary; steps -30, light foley -26, loops -24 integrated) and no take over -1 dBTP, and packed into the same file under the group names in parentheses (`stone_walk_0`, ...):

- "Footsteps_Mountain_Boots_Rock_Sequence_Mono" by Nox_Sound, CC0 1.0, https://freesound.org/s/558812/ (stone_walk, stone_walk_b, stone_run, stone_scrape)
- "Footsteps_Mountain_Boots_Rock_Jump_Sequence_Mono" by Nox_Sound, CC0 1.0, https://freesound.org/s/558477/ (stone_land)
- "Footsteps_Mountain_Boots_Gravel_Mono" by Nox_Sound, CC0 1.0, https://freesound.org/s/556002/ (gravel_walk, gravel_walk_b, gravel_run, gravel_land, gravel_scrape)
- "Footsteps_Mountain_Boots_Tile_Mono" by Nox_Sound, CC0 1.0, https://freesound.org/s/555868/ (tile_walk, tile_run, tile_land, tile_scrape)
- "Footsteps_Walk" by Nox_Sound, CC0 1.0, https://freesound.org/s/490951/ (tile_walk_b, wet_walk, water_walk)
- "Footsteps_Mountain_Boots_Grass_Mono" by Nox_Sound, CC0 1.0, https://freesound.org/s/556042/ (grass_walk, grass_walk_b, grass_run, grass_land)
- "footsteps socks wood" by Yuval, CC0 1.0, https://freesound.org/s/210770/ (wood_walk)
- "Walking On A Wooden Floor" by ralph.whitehead, CC0 1.0, https://freesound.org/s/331446/ (wood_walk_b)
- "01-29 Footsteps, Wood, Barefoot, Running 1" by SpliceSound, CC0 1.0, https://freesound.org/s/369639/ (wood_run)
- "01-31 Footsteps, Wood, Barefoot, Jumps & Scuffs" by SpliceSound, CC0 1.0, https://freesound.org/s/369642/ (wood_land)
- "Human_Steps_Barefoot_Wood" by LamaMakesMusic, CC0 1.0, https://freesound.org/s/403600/ (wood_land)
- "Walking on sand and gravel 2" by fthgurdy, CC0 1.0, https://freesound.org/s/528953/ (sand_walk)
- "puddlewalk" by j1987, CC0 1.0, https://freesound.org/s/106395/ (wet_walk_b)
- "Walking on Crunchy Ice (01/30/2014)" by courter, CC0 1.0, https://freesound.org/s/447822/ (ice_walk)
- "Foley_Whoosh_Clothes" by Nox_Sound, CC0 1.0, https://freesound.org/s/495390/ (cloth_swish)
- "Jacket/Cloth Rustle 3" by brandondelehoy, CC0 1.0, https://freesound.org/s/494789/ (cloth_rustle)
- "Jacket/Cloth Rustle 1" by brandondelehoy, CC0 1.0, https://freesound.org/s/494791/ (cloth_rustle)
- "Jacket/Cloth Rustle 5" by brandondelehoy, CC0 1.0, https://freesound.org/s/494795/ (cloth_rustle)
- "Jacket/Cloth Rustle 10" by brandondelehoy, CC0 1.0, https://freesound.org/s/494796/ (cloth_rustle)
- "bodyfall on carpet" by kooust, CC0 1.0, https://freesound.org/s/455536/ (body_fall)
- "Body falling on the ground 1" by ihitokage, CC0 1.0, https://freesound.org/s/395331/ (body_fall)
- "Body falling on the ground 2" by ihitokage, CC0 1.0, https://freesound.org/s/395325/ (body_fall)
- "Body fall_04" by deleted_user_2104797, CC0 1.0, https://freesound.org/s/346692/ (body_fall)
- "Thump" by Macif, CC0 1.0, https://freesound.org/s/207824/ (body_thud)
- "bodyfall heavy single thump gym mat" by kyles, CC0 1.0, https://freesound.org/s/637240/ (body_thud)
- "Jump_Landing_Wood_02" by IPaddeh, CC0 1.0, https://freesound.org/s/422869/ (body_thud)
- "Short Whoosh, 13x" by Kinoton, CC0 1.0, https://freesound.org/s/427979/ (swing)
- "Swipe Whoosh" by qubodup, CC0 1.0, https://freesound.org/s/60007/ (swish)
- "Swosh swoosh whoosh air sound, free, high quality" by qubodup, CC0 1.0, https://freesound.org/s/60026/ (swish)
- "swosh-08.flac - 'stick cutting air'" by qubodup, CC0 1.0, https://freesound.org/s/59995/ (swish)
- "Whoosh #1" by Kinoton, CC0 1.0, https://freesound.org/s/427823/ (swish)
- "Face Punch, Body Impact, 4x" by Kinoton, CC0 1.0, https://freesound.org/s/503277/ (punch)
- "Fist Punch or kick" by rcroller, CC0 1.0, https://freesound.org/s/424144/ (punch_body)
- "Medium Pillow Hit" by saturdaysoundguy, CC0 1.0, https://freesound.org/s/388031/ (punch_body)
- "Loud Pillow Hit 2" by saturdaysoundguy, CC0 1.0, https://freesound.org/s/388035/ (punch_body)
- "Blocking Arm With Hand" by mmasonghi, CC0 1.0, https://freesound.org/s/321810/ (block)
- "Grab 1" by ihitokage, CC0 1.0, https://freesound.org/s/395328/ (block)
- "Grab 2" by ihitokage, CC0 1.0, https://freesound.org/s/395333/ (block)
- "Grab 3" by ihitokage, CC0 1.0, https://freesound.org/s/395332/ (block)
- "Deep Impact" by Poligonstudio, CC0 1.0, https://freesound.org/s/441593/ (impact_deep)
- "Foley_Impact_Stones_Strong_Debris_Stereo_DS" by Nox_Sound, CC0 1.0, https://freesound.org/s/554148/ (debris)
- "Gravel Impacts and Falls" by lolamadeus, CC0 1.0, https://freesound.org/s/179341/ (gravel_hit)
- "Ice Cracks" by karlis.stigis, CC0 1.0, https://freesound.org/s/168712/ (ice_crack)
- "Break Ice" by davilca, CC0 1.0, https://freesound.org/s/677230/ (ice_break)
- "Breaking icicles" by AugustSandberg, CC0 1.0, https://freesound.org/s/677719/ (icicle)
- "ZXAudiocraft - Glass - Break 017" by zxaudiocraft, CC0 1.0, https://freesound.org/s/521340/ (shatter)
- "Electric Sparks" by kev_durr, CC0 1.0, https://freesound.org/s/396470/ (spark)
- "Welding_Electric Sparks" by weaveofkev, CC0 1.0, https://freesound.org/s/396240/ (weld)
- "Taser/High Voltage discharge" by The_Chemical_Workshop, CC0 1.0, https://freesound.org/s/403252/ (taser)
- "jacobs ladder from side" by parabolix, CC0 1.0, https://freesound.org/s/449013/ (arc_loop)
- "Electricity 3" by PureAudioNinja, CC0 1.0, https://freesound.org/s/341611/ (crackle_loop)
- "Neon Lamp, Switch On, Hum" by Kinoton, CC0 1.0, https://freesound.org/s/351430/ (hum_loop)
- "Thunder, Close" by Fission9, CC0 1.0, https://freesound.org/s/505113/ (thunder)
- "Whoosh" by kingsrow, CC0 1.0, https://freesound.org/s/181577/ (fire_whoosh)
- "fire-whoosh" by hnhnh, CC0 1.0, https://freesound.org/s/244926/ (fire_whoosh)
- "Gas Torch Light" by SyntaxSeed, CC0 1.0, https://freesound.org/s/244229/ (ignite)
- "campfire" by aerror, CC0 1.0, https://freesound.org/s/350757/ (fire_crackle, fire_loop)
- "Sizzle / Acid Burn" by bottles, CC0 1.0, https://freesound.org/s/382313/ (sizzle)
- "Match Sizzle 02" by squareal, CC0 1.0, https://freesound.org/s/237407/ (sizzle)
- "Steam/hiss" by wubitog, CC0 1.0, https://freesound.org/s/234782/ (steam)
- "hissing_gas - zischendes gas" by Taberius, CC0 1.0, https://freesound.org/s/327534/ (gas_loop)
- "Pouring Liquid" by Dvideoguy, CC0 1.0, https://freesound.org/s/207781/ (pour)
- "Zippo Lighter" by DapperDaniel, CC0 1.0, https://freesound.org/s/202748/ (zippo)
- "Rope Tightening" by EugeneEverett, CC0 1.0, https://freesound.org/s/596513/ (rope_tight)
- "hamp rope creaks" by 6polnic, CC0 1.0, https://freesound.org/s/231438/ (rope_creak)
- "Stretch - Medium" by stevenmaertens, CC0 1.0, https://freesound.org/s/676987/ (stretch)
- "Stretch - Short" by stevenmaertens, CC0 1.0, https://freesound.org/s/676988/ (stretch)
- "Leather Creak / Stretching" by IENBA, CC0 1.0, https://freesound.org/s/536187/ (leather)
- "singing bowl strike sound" by inoshirodesign, CC0 1.0, https://freesound.org/s/271370/ (bowl)
- "Singing Bowl - Soft Stick Meditative Hit" by Rimych, CC0 1.0, https://freesound.org/s/616335/ (bowl)
- "ANI Big Pipe Hit" by ani_music, CC0 1.0, https://freesound.org/s/244983/ (pipe)
- "metal_rings_04" by Department64, CC0 1.0, https://freesound.org/s/95275/ (metal_ring)
- "Rubber Shoe Squeak" by baidonovan, CC0 1.0, https://freesound.org/s/187343/ (squeak)
- "shoesqueakingonfloor" by BiancaDrey, CC0 1.0, https://freesound.org/s/543574/ (squeak)
- "Deep Whoosh #1" by Kinoton, CC0 1.0, https://freesound.org/s/351256/ (whoosh_deep)
- "Heavy Whoosh" by SoundBiterSFX, CC0 1.0, https://freesound.org/s/730959/ (whoosh_heavy)
- "thwop" by joeliomartini, CC0 1.0, https://freesound.org/s/89603/ (thwop)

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
