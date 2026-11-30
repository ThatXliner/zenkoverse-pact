// The recordings in the sound pack that are not Kenney's: CC0 field and
// foley recordings from Freesound, each pinned by its preview URL and the
// first 16 hex digits of the file's SHA-256, so a rebuild cuts the same
// takes from the same bytes. tools/build-assets.mjs downloads them (--fetch),
// cuts them, levels them and packs them; it writes CREDITS.md from this list.
//
// A recording is [freesound id, author, title, preview path, sha256 prefix, clips].
// Each clip names a group of takes, numbered from 0 (`stone_walk_0`, ...);
// a group cut from two recordings numbers on from the first. A clip is:
//   { from, to, gap, n, max }  the sounds tools/find-takes.mjs finds between
//                              `from` and `to` s (the `n` loudest, if given),
//                              each at most `max` s long
//   { at: [[start, length], ...] }  those spans, as they are
//   { loop: [start, length] }  one span made to loop: its last 0.25 s is
//                              crossfaded into its start
// Options on any clip: `target` (LUFS, see LEVELS) and `mono` (fold a stereo source).

// Each recording's takes in a group are levelled together, so they keep
// their natural differences: the median take's loudest 400 ms (BS.1770
// momentary loudness) lands on its group's target, and no take's true peak
// goes over `ceiling` dBTP; then each take is drawn `even` of the way to the
// median, so a walk keeps its variety without a step that drops out or jumps.
// A loop is levelled by its integrated loudness.
// Steps, scrapes and quiet foley have sharp fronts and little body: at -18
// they would hit the ceiling first and land wherever their peaks allowed, so
// they have a lower target that every one of them reaches. A take more than
// `scrap` dB under its siblings is dropped. A cue's layer gain is then a
// level relative to these.
export const LEVELS = {
  target: -18, ceiling: -1, loops: -24, scrap: 12, even: 0.5,
  groups: [
    [/_(walk|run|land|scrape)(_b)?$/, -30],
    [/^(cloth|block|zippo|stretch|leather|squeak|rope|sizzle|fire_crackle|weld|spark|ice_|icicle)/, -26],
  ],
};
// Opus kb/s, by channels.
export const BITRATE = { 1: 64, 2: 96 };

export const FREESOUND = 'https://cdn.freesound.org/previews/';
export const RECORDINGS = [
  // ------------------------------------------------ footsteps: walk, run, land and scrape, by surface
  [558812, 'Nox_Sound', 'Footsteps_Mountain_Boots_Rock_Sequence_Mono', '558/558812_9250976-hq.mp3', 'a0afca457d75bf46', {
    stone_walk: { from: 0.8, to: 9.0, gap: 0.6, max: 0.6 },
    stone_walk_b: { from: 9.1, to: 18.7, gap: 0.6, max: 0.6 },
    stone_run: { from: 20.0, to: 38.5, gap: 0.33, n: 12, max: 0.34 },
    stone_scrape: { from: 62.8, to: 70.8, gap: 0.5, n: 6, max: 0.7 },
  }],
  [558477, 'Nox_Sound', 'Footsteps_Mountain_Boots_Rock_Jump_Sequence_Mono', '558/558477_9250976-hq.mp3', '6e57c97f7c2bc854', {
    stone_land: { gap: 0.2, n: 6, max: 0.6 },
  }],
  [556002, 'Nox_Sound', 'Footsteps_Mountain_Boots_Gravel_Mono', '556/556002_9250976-hq.mp3', '0510a7626e5e4c7c', {
    gravel_walk: { from: 0.3, to: 6.6, gap: 0.8, max: 0.7 },
    gravel_walk_b: { from: 6.8, to: 12.4, gap: 0.8, max: 0.7 },
    gravel_run: { from: 13.5, to: 17.9, gap: 0.38, max: 0.42 },
    gravel_land: { from: 18.6, to: 26.6, gap: 0.2, n: 5, max: 0.6 },
    gravel_scrape: { from: 27.7, to: 37.4, gap: 0.6, n: 8, max: 0.7 },
  }],
  [555868, 'Nox_Sound', 'Footsteps_Mountain_Boots_Tile_Mono', '555/555868_9250976-hq.mp3', 'c9c6d878bed85637', {
    tile_walk: { from: 0, to: 9.2, gap: 0.8, max: 0.6 },
    tile_run: { from: 10.3, to: 15.5, gap: 0.38, max: 0.4 },
    tile_land: { from: 16.3, to: 24.8, gap: 0.2, n: 5, max: 0.6 },
    tile_scrape: { from: 25.8, to: 31.3, gap: 0.6, n: 6, max: 0.7 },
  }],
  [490951, 'Nox_Sound', 'Footsteps_Walk', '490/490951_9250976-hq.mp3', '51cff806618c3c1b', {
    tile_walk_b: { from: 5.3, to: 10.3, gap: 0.8, max: 0.5 },
    wet_walk: { from: 11.3, to: 17.3, gap: 0.9, max: 0.7 },
    water_walk: { from: 18.2, to: 27.2, gap: 1.2, max: 1.0 },
  }],
  [556042, 'Nox_Sound', 'Footsteps_Mountain_Boots_Grass_Mono', '556/556042_9250976-hq.mp3', '7d4be74dac83b41f', {
    grass_walk: { from: 0, to: 9.2, gap: 0.8, max: 0.7 },
    grass_walk_b: { from: 9.4, to: 19.4, gap: 0.8, max: 0.7 },
    grass_run: { from: 20.6, to: 30.5, gap: 0.36, n: 12, max: 0.45 },
    grass_land: { from: 31.3, to: 47.2, gap: 0.2, n: 6, max: 0.6 },
  }],
  // Indoors on the boards the dojo's people go in socks; the hall's visitors keep their shoes.
  [210770, 'Yuval', 'footsteps socks wood', '210/210770_770707-hq.mp3', '741bd2fc38548adc', {
    wood_walk: { from: 0.3, to: 26.2, gap: 0.45, n: 10, max: 0.45 },
  }],
  [331446, 'ralph.whitehead', 'Walking On A Wooden Floor', '331/331446_1971023-hq.mp3', '9301f49d49cc5056', {
    wood_walk_b: { from: 0.9, to: 18.4, gap: 0.45, n: 10, max: 0.5, mono: true },
  }],
  [369639, 'SpliceSound', '01-29 Footsteps, Wood, Barefoot, Running 1', '369/369639_1480854-hq.mp3', '693941072e16a073', {
    wood_run: { from: 0.3, to: 16.2, gap: 0.25, n: 10, max: 0.3 },
  }],
  [369642, 'SpliceSound', '01-31 Footsteps, Wood, Barefoot, Jumps & Scuffs', '369/369642_1480854-hq.mp3', 'a516186de305a310', {
    wood_land: { from: 0, to: 8, gap: 0.2, n: 3, max: 0.6 },
  }],
  [403600, 'LamaMakesMusic', 'Human_Steps_Barefoot_Wood', '403/403600_3012788-hq.mp3', 'e351b579f0e1e3b2', {
    wood_land: { from: 8.5, to: 13.3, gap: 0.2, n: 2, max: 0.6 },
  }],
  // The ring's raked sand.
  [528953, 'fthgurdy', 'Walking on sand and gravel 2', '528/528953_3302313-hq.mp3', '9f55fe36a65699f4', {
    sand_walk: { gap: 0.9, n: 7, max: 0.7 },
  }],
  [106395, 'j1987', 'puddlewalk', '106/106395_367313-hq.mp3', 'e149bb9ed789cc1f', {
    wet_walk_b: { gap: 0.45, n: 8, max: 0.55 },
  }],
  // The pond while Rime holds it frozen.
  [447822, 'courter', 'Walking on Crunchy Ice (01/30/2014)', '447/447822_1224849-hq.mp3', '2cab5f799925fb02', {
    ice_walk: { from: 60, to: 84, gap: 0.45, n: 10, max: 0.5 },
  }],

  // ------------------------------------------------ the body: cloth, falls, landings
  [495390, 'Nox_Sound', 'Foley_Whoosh_Clothes', '495/495390_9250976-hq.mp3', '2b00c696b8028a79', {
    cloth_swish: { gap: 0.5, max: 0.6 },
  }],
  [494789, 'brandondelehoy', 'Jacket/Cloth Rustle 3', '494/494789_4682121-hq.mp3', '8cb5f865a8e40298', { cloth_rustle: { n: 1, max: 1 } }],
  [494791, 'brandondelehoy', 'Jacket/Cloth Rustle 1', '494/494791_4682121-hq.mp3', 'e61cc9a3d3c32f8e', { cloth_rustle: { n: 1, max: 1 } }],
  [494795, 'brandondelehoy', 'Jacket/Cloth Rustle 5', '494/494795_4682121-hq.mp3', '26d3d46261222a38', { cloth_rustle: { n: 1, max: 1 } }],
  [494796, 'brandondelehoy', 'Jacket/Cloth Rustle 10', '494/494796_4682121-hq.mp3', '1b27d1f7ec0576fa', { cloth_rustle: { n: 1, max: 1 } }],
  [455536, 'kooust', 'bodyfall on carpet', '455/455536_1842841-hq.mp3', '3cfa4b5a737a1c6c', {
    body_fall: { gap: 1.0, max: 1.2 },
  }],
  [395331, 'ihitokage', 'Body falling on the ground 1', '395/395331_1675920-hq.mp3', '791434afa4bf2051', { body_fall: { n: 1, max: 0.8 } }],
  [395325, 'ihitokage', 'Body falling on the ground 2', '395/395325_1675920-hq.mp3', '00decb86820cd987', { body_fall: { n: 1, max: 1.2 } }],
  [346692, 'deleted_user_2104797', 'Body fall_04', '346/346692_2104797-hq.mp3', '64114d1860d23f01', { body_fall: { n: 1, max: 1.2 } }],
  [207824, 'Macif', 'Thump', '207/207824_3035766-hq.mp3', '4e24629effaba069', { body_thud: { n: 1, max: 0.5, mono: true } }],
  [637240, 'kyles', 'bodyfall heavy single thump gym mat', '637/637240_612689-hq.mp3', '5ef7df57dbdda78f', { body_thud: { n: 1, max: 0.7 } }],
  [422869, 'IPaddeh', 'Jump_Landing_Wood_02', '422/422869_6613468-hq.mp3', '7a0bcd15b4bfaa5e', { body_thud: { n: 1, max: 0.6, mono: true } }],

  // ------------------------------------------------ fighting: the air a blow cuts, what it lands on
  [427979, 'Kinoton', 'Short Whoosh, 13x', '427/427979_2247456-hq.mp3', '1fcee738b55df8ed', {
    swing: { gap: 0.6, max: 0.4 },
  }],
  [60007, 'qubodup', 'Swipe Whoosh', '60/60007_71257-hq.mp3', '18bab6ab4fa3c399', { swish: { n: 1, max: 0.4 } }],
  [60026, 'qubodup', 'Swosh swoosh whoosh air sound, free, high quality', '60/60026_71257-hq.mp3', '2c634c18f58e97f8', { swish: { n: 1, max: 0.4 } }],
  [59995, 'qubodup', "swosh-08.flac - 'stick cutting air'", '59/59995_71257-hq.mp3', 'f3886e500cab8350', { swish: { n: 1, max: 0.3 } }],
  [427823, 'Kinoton', 'Whoosh #1', '427/427823_2247456-hq.mp3', '22c128c9f871a34e', { swish: { n: 1, max: 0.45 } }],
  [503277, 'Kinoton', 'Face Punch, Body Impact, 4x', '503/503277_2247456-hq.mp3', '35d58e6f09933a1c', {
    punch: { gap: 0.2, n: 5, max: 0.4 },
  }],
  [424144, 'rcroller', 'Fist Punch or kick', '424/424144_2658741-hq.mp3', '429c1f278e67350a', { punch_body: { n: 1, max: 0.45 } }],
  [388031, 'saturdaysoundguy', 'Medium Pillow Hit', '388/388031_7280678-hq.mp3', '309faf03d92d4c14', { punch_body: { n: 1, max: 0.45 } }],
  [388035, 'saturdaysoundguy', 'Loud Pillow Hit 2', '388/388035_7280678-hq.mp3', '989bc9ef7a69d177', { punch_body: { n: 1, max: 0.5 } }],
  [321810, 'mmasonghi', 'Blocking Arm With Hand', '321/321810_5501856-hq.mp3', 'c187bcd1d83998a6', { block: { n: 1, max: 0.4 } }],
  [395328, 'ihitokage', 'Grab 1', '395/395328_1675920-hq.mp3', '32ccf5f988329b63', { block: { n: 1, max: 0.4 } }],
  [395333, 'ihitokage', 'Grab 2', '395/395333_1675920-hq.mp3', 'adf08f65ddc9784f', { block: { n: 1, max: 0.4 } }],
  [395332, 'ihitokage', 'Grab 3', '395/395332_1675920-hq.mp3', 'aa6e936e3c79af7d', { block: { n: 1, max: 0.4 } }],
  [441593, 'Poligonstudio', 'Deep Impact', '441/441593_7383104-hq.mp3', '7d063973ecb9f81d', {
    impact_deep: { at: [[0.04, 2.4]] },
  }],
  [554148, 'Nox_Sound', 'Foley_Impact_Stones_Strong_Debris_Stereo_DS', '554/554148_9250976-hq.mp3', '53f0356a8376daf6', {
    debris: { gap: 1.5, max: 2.8 },
  }],
  [179341, 'lolamadeus', 'Gravel Impacts and Falls', '179/179341_544580-hq.mp3', '0b8c4a326713d2a4', {
    gravel_hit: { gap: 0.5, n: 4, max: 1.2 },
  }],

  // ------------------------------------------------ the Techniques' physical layers
  // Rime: ice cracking, breaking, splintering.
  [168712, 'karlis.stigis', 'Ice Cracks', '168/168712_853134-hq.mp3', 'd0985639115e7687', { ice_crack: { gap: 0.45, n: 10, max: 0.5 } }],
  [677230, 'davilca', 'Break Ice', '677/677230_1177772-hq.mp3', '3e60a2f936aee669', { ice_break: { gap: 0.4, n: 8, max: 0.55 } }],
  [677719, 'AugustSandberg', 'Breaking icicles', '677/677719_1934171-hq.mp3', '6b1319fe4f31f2c7', { icicle: { gap: 0.5, n: 6, max: 0.7 } }],
  [521340, 'zxaudiocraft', 'ZXAudiocraft - Glass - Break 017', '521/521340_11532980-hq.mp3', '10bb1d7ea244460b', { shatter: { at: [[0, 2.4]] } }],
  // Electro: a 35 kV supply's sparks, an arc welder, a taser, a Jacob's ladder held, a neon hum, close thunder.
  [396470, 'kev_durr', 'Electric Sparks', '396/396470_5415774-hq.mp3', '11d14640af779923', { spark: { gap: 0.4, n: 10, max: 0.5 } }],
  [396240, 'weaveofkev', 'Welding_Electric Sparks', '396/396240_453602-hq.mp3', 'ffd8e3cc4eebf2ea', { weld: { gap: 0.5, n: 5, max: 0.7 } }],
  [403252, 'The_Chemical_Workshop', 'Taser/High Voltage discharge', '403/403252_7809148-hq.mp3', 'b090ee16b3b8a5af', { taser: { gap: 0.5, n: 3, max: 0.4 } }],
  [449013, 'parabolix', 'jacobs ladder from side', '449/449013_1036771-hq.mp3', '6fd5cbf0c82b83f3', { arc_loop: { loop: [2.0, 3.0] } }],
  [341611, 'PureAudioNinja', 'Electricity 3', '341/341611_5939807-hq.mp3', '632f8f43c41a03ae', { crackle_loop: { loop: [1.0, 3.0] } }],
  [351430, 'Kinoton', 'Neon Lamp, Switch On, Hum', '351/351430_2247456-hq.mp3', '42aa65319c93aea2', { hum_loop: { loop: [5.0, 3.0] } }],
  [505113, 'Fission9', 'Thunder, Close', '505/505113_9395330-hq.mp3', '1a0c4e1c05b5a871', { thunder: { at: [[0.3, 3.0]] } }],
  // Heat and Fuel: flame catching and roaring, fire crackling, water on hot metal, gas, a lighter.
  [181577, 'kingsrow', 'Whoosh', '181/181577_1857065-hq.mp3', '32a39e33c5d5069a', { fire_whoosh: { at: [[1.45, 1.4]] } }],
  [244926, 'hnhnh', 'fire-whoosh', '244/244926_3983630-hq.mp3', 'f7c5e6618b15c4f0', { fire_whoosh: { gap: 0.45, n: 5, max: 0.7 } }],
  [244229, 'SyntaxSeed', 'Gas Torch Light', '244/244229_4465058-hq.mp3', '5a7f9baf36cbb291', { ignite: { at: [[4.3, 2.0]] } }],
  [350757, 'aerror', 'campfire', '350/350757_2472895-hq.mp3', '53814d6715e9ed90', {
    fire_crackle: { gap: 0.5, n: 8, max: 0.7 },
    fire_loop: { loop: [12.0, 4.0] },
  }],
  [382313, 'bottles', 'Sizzle / Acid Burn', '382/382313_460876-hq.mp3', 'a47d705449e1cdff', { sizzle: { gap: 0.5, n: 8, max: 0.8 } }],
  [237407, 'squareal', 'Match Sizzle 02', '237/237407_1502374-hq.mp3', '5b3423e894027779', { sizzle: { at: [[0, 0.9]] } }],
  [234782, 'wubitog', 'Steam/hiss', '234/234782_3501487-hq.mp3', '3931e43d3e7738ab', { steam: { at: [[0.1, 1.3]] } }],
  [327534, 'Taberius', 'hissing_gas - zischendes gas', '327/327534_2968631-hq.mp3', '16e41b2f71fc4da2', { gas_loop: { loop: [3.0, 3.0] } }],
  [207781, 'Dvideoguy', 'Pouring Liquid', '207/207781_2046066-hq.mp3', '309bf3f785efe128', { pour: { gap: 0.5, n: 3, max: 0.8 } }],
  [202748, 'DapperDaniel', 'Zippo Lighter', '202/202748_3363535-hq.mp3', '785a23c78deffc43', { zippo: { gap: 0.5, n: 6, max: 0.5 } }],
  // Tension: rope drawn tight and creaking, rubber and leather stretched.
  [596513, 'EugeneEverett', 'Rope Tightening', '596/596513_10974703-hq.mp3', 'a4b76a63a2fc750f', { rope_tight: { gap: 0.45, n: 6, max: 0.7 } }],
  [231438, '6polnic', 'hamp rope creaks', '231/231438_2016452-hq.mp3', '3beace17beb1b1a8', { rope_creak: { gap: 0.45, n: 6, max: 0.6 } }],
  [676987, 'stevenmaertens', 'Stretch - Medium', '676/676987_2578040-hq.mp3', 'aace2e4aedcd1625', { stretch: { gap: 0.45, max: 0.5 } }],
  [676988, 'stevenmaertens', 'Stretch - Short', '676/676988_2578040-hq.mp3', 'e7dbbbbabfc5f412', { stretch: { gap: 0.45, max: 0.5 } }],
  [536187, 'IENBA', 'Leather Creak / Stretching', '536/536187_9616576-hq.mp3', 'b6797e2927696380', { leather: { gap: 0.45, n: 6, max: 0.55 } }],
  // Echo: struck bowls and metal ringing.
  [271370, 'inoshirodesign', 'singing bowl strike sound', '271/271370_5159066-hq.mp3', '5841d9a2a3ad026c', { bowl: { at: [[0, 3.0]] } }],
  [616335, 'Rimych', 'Singing Bowl - Soft Stick Meditative Hit', '616/616335_11045601-hq.mp3', '41e0b518d23dd9e4', { bowl: { at: [[0, 3.5]] } }],
  [244983, 'ani_music', 'ANI Big Pipe Hit', '244/244983_3008343-hq.mp3', 'ff93844c19410729', { pipe: { at: [[0.4, 0.6]] } }],
  [95275, 'Department64', 'metal_rings_04', '95/95275_861714-hq.mp3', '23b04c72c54a6e8f', { metal_ring: { gap: 1, max: 1.6 } }],
  // Friction: rubber soles squealing.
  [187343, 'baidonovan', 'Rubber Shoe Squeak', '187/187343_3297044-hq.mp3', '7bedc86f6bd6b4a5', { squeak: { n: 1, max: 0.4 } }],
  [543574, 'BiancaDrey', 'shoesqueakingonfloor', '543/543574_11124579-hq.mp3', 'afdcb0932f8d1fd2', { squeak: { gap: 0.4, n: 8, max: 0.5 } }],
  // Shift, Dark Dimension and Blink: air displaced, sucked in, thrown out.
  [351256, 'Kinoton', 'Deep Whoosh #1', '351/351256_2247456-hq.mp3', '8e4dccf0697f7faf', { whoosh_deep: { at: [[0.15, 1.2]] } }],
  [730959, 'SoundBiterSFX', 'Heavy Whoosh', '730/730959_15857333-hq.mp3', '4fcd399e968a623a', { whoosh_heavy: { gap: 1, n: 3, max: 2.2 } }],
  [89603, 'joeliomartini', 'thwop', '89/89603_1454159-hq.mp3', '412a6b55143948cd', { thwop: { at: [[0.3, 0.45]] } }],
];
