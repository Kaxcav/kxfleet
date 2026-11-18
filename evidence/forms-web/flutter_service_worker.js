'use strict';
const MANIFEST = 'flutter-app-manifest';
const TEMP = 'flutter-temp-cache';
const CACHE_NAME = 'flutter-app-cache';

const RESOURCES = {"flutter_bootstrap.js": "726e98640ec921cc6131a5c4a21f6ac4",
"version.json": "39988c5a29aac8cf27e16743477f9b10",
"index.html": "b0fc13771fb18ce0f4ee3a6ff9656dea",
"/": "b0fc13771fb18ce0f4ee3a6ff9656dea",
"index.php": "46ac990120d2b0d9f1c37034ae7a0667",
"main.dart.js": "c9a46c637b29a33586f906a9ad7d9824",
"flutter.js": "f393d3c16b631f36852323de8e583132",
"favicon.png": "828804407e65cdb202c348b417ddf747",
"icons/Icon-192.png": "ac9a721a12bbc803b44f645561ecb1e1",
"icons/Icon-maskable-192.png": "c457ef57daa1d16f64b27b786ec2ea3c",
"icons/Icon-maskable-512.png": "301a7604d45b3e739efc881eb04896ea",
"icons/Icon-512.png": "96e752610906ba2a93c65f8abe1645f1",
"manifest.json": "1d5c13d2da474dc3da0147cb795d2d94",
"assets/AssetManifest.json": "de6daf83e1beb26792947395acd926e2",
"assets/NOTICES": "8c2ebb75120d1ee9065a9c6d4f359f7c",
"assets/FontManifest.json": "d8c4e847983809bef741a7c27ed948c4",
"assets/AssetManifest.bin.json": "e558a20f6db5c9548bb5d9f71b6efc03",
"assets/packages/material_design_icons_flutter/lib/fonts/materialdesignicons-webfont.ttf": "d10ac4ee5ebe8c8fff90505150ba2a76",
"assets/packages/iconsax_flutter/fonts/FlutterIconsax.ttf": "76bd55cc08e511bb603cc53003b81051",
"assets/packages/flutter_image_compress_web/assets/pica.min.js": "6208ed6419908c4b04382adc8a3053a2",
"assets/packages/flutter_dropzone_web/assets/flutter_dropzone.js": "ec6cc114195fbeef7767f059790356fd",
"assets/shaders/ink_sparkle.frag": "ecc85a2e95f5e9f53123dcaf8cb9b6ce",
"assets/AssetManifest.bin": "9431691edbe3941719a8394c41c9a6bf",
"assets/fonts/MaterialIcons-Regular.otf": "e7069dfd19b331be16bed984668fe080",
"assets/assets/checklists.json": "24e8da42a0d69e6b764b652c729f1e05",
"assets/assets/images/logo_horizontal_dark.png": "fc6436b315f8cde21c15213a47964bc2",
"assets/assets/images/checklist_introducao_dark.png": "a5909c9aecbd6926eabfa43d55fdcc52",
"assets/assets/images/mock_plate.jpeg": "3994ae65e6d3d82d86e0be5df63b84de",
"assets/assets/images/app_icon.jpg": "0c403721d59d0be9df79476a07e1b21e",
"assets/assets/images/logo_horizontal_light.png": "e446f358a07bf7405e18ecb2b9fa6350",
"assets/assets/images/logo_dark.png": "f9f9cc651cd8193ddd1b2838f924241e",
"assets/assets/images/defaultUser.png": "623ff1f3e7e8418b76a22882ae5d5404",
"assets/assets/images/checklist_introducao.png": "edaf6046f3d637cfc7ed4f16f6b608ba",
"assets/assets/images/logo_light.png": "159f20b5066fe3d2bb36bcdb9ac839a1",
"assets/assets/images/dotted_line.png": "4fff709c16bb46a2243b310dd67b6135",
"assets/assets/images/masks/mask_portrait.svg": "b6d733eb9dd52d0a424c83df63e2574b",
"assets/assets/images/masks/mask_hodometro_vertical.svg": "97b19d45d0adc22eb9b82555875813d6",
"assets/assets/images/masks/mask_qr_code.svg": "89f8b761aba2e807e852f9280dd6836a",
"assets/assets/images/masks/mask_bumper_truck.svg": "5525d58c6a0e4c2b5459a3f6177b215f",
"assets/assets/images/masks/mask_back_truck.svg": "096cd5b71e570312e6bf0bfbaa69a8e8",
"assets/assets/images/masks/mask_tire_car.svg": "7595e1d4fc70bfd114c8e341d3692c5b",
"assets/assets/images/masks/mask_frontal_car.svg": "929a7d610645362ef84c327f282e118f",
"assets/assets/images/masks/mask_spare_tire.svg": "dfd7e1bfd6fbd5532bf34b8754eaabd8",
"assets/assets/images/masks/mask_left_side_truck.svg": "53fb0111f3dbad9b9d11b2c560bd26b8",
"assets/assets/images/masks/mask_cnh.svg": "b6d733eb9dd52d0a424c83df63e2574b",
"assets/assets/images/masks/mask_frontal_truck.svg": "8eb22afb8d16b2844e7979b53ebf2655",
"assets/assets/images/masks/mask_back_car.svg": "571ad8df877fa24219a93efb398caeb9",
"assets/assets/images/masks/mask_tire_truck.svg": "0dbc790a543b3d1e26b10fc10b38dee9",
"assets/assets/images/masks/mask_right_side_truck.svg": "f7d22830b06e3f4122fe4c974c956498",
"assets/assets/images/masks/mask_left_side_car.svg": "b42bad0fcaeed1eff835cbf2bf683cdb",
"assets/assets/images/masks/mask_hodometro_horizontal.svg": "814b1b4e3c850a14819e32f043caed51",
"assets/assets/images/masks/mask_right_side_car.svg": "890a7bbb6061ef6224b2d3e7910c5d65",
"assets/assets/images/masks/mask_key.svg": "5513b32c266536f5a068eae9fc38f674",
"assets/assets/images/masks/mask_bar_code.svg": "fbd0b00b4b1b940eb5ba78b8f7db4c33",
"assets/assets/loading.gif": "ac37392e7f0ac9ce40ef956a4c14f67c",
"assets/assets/startAgenda.json": "aeab4c159e123fc1ce94f824f2a2c1ff",
"assets/assets/icons/checklist_rate/rate_star_nok.png": "e7932ea4abe974db12a866bb640c8dee",
"assets/assets/icons/checklist_rate/rate_emoji_4_nok.png": "7010aed535521ca8fa771a444f36bdf7",
"assets/assets/icons/checklist_rate/rate_emoji_4_ok.png": "400a4cd80f5ea3c340c50250f4a0651f",
"assets/assets/icons/checklist_rate/rate_like_nok.png": "94eb5c408e0a16d9b79ca3e163883bb5",
"assets/assets/icons/checklist_rate/rate_emoji_5_nok.png": "590cc77eaee1c43c016d70a1a93ea3dc",
"assets/assets/icons/checklist_rate/rate_emoji_2_ok.png": "0c370096f11a583ddd8dc15f7239f5fd",
"assets/assets/icons/checklist_rate/rate_heart_nok.png": "cf6ff609ea20349dfb227a51e98484af",
"assets/assets/icons/checklist_rate/rate_emoji_5_ok.png": "0d1d1a56291ecae95b8b13a6edae7235",
"assets/assets/icons/checklist_rate/rate_emoji_3_nok.png": "eb7fa47b90f6755e00234ecaa4f7a25a",
"assets/assets/icons/checklist_rate/rate_emoji_2_nok.png": "b71e81c834524a3b35d0001023bd8891",
"assets/assets/icons/checklist_rate/rate_like_ok.png": "bd9a0af694c3044df94771504d3ea2e6",
"assets/assets/icons/checklist_rate/rate_star_ok.png": "4d70be6711f159883db21d5bf5ef2372",
"assets/assets/icons/checklist_rate/rate_emoji_3_ok.png": "e177fe0772a6726017d5b64a351485b5",
"assets/assets/icons/checklist_rate/rate_heart_ok.png": "555c0596ec81ce26a51281e944195bd2",
"assets/assets/icons/checklist_rate/rate_emoji_1_ok.png": "9543480f7d04738462d4ee36631fd0c2",
"assets/assets/icons/checklist_rate/rate_emoji_1_nok.png": "d67123cb3cba28a0658f74cd5ede8886",
"assets/assets/icons/icon_bottom_bar_new.png": "2a1afa7fe062d3289d7684b568e1af4b",
"assets/assets/icons/icon_checks_calendar_green.png": "43757248082ba2a581751b788839fd88",
"assets/assets/icons/icon_chevron_left.png": "b810f9ad643a8707423d7fee38c0b9d3",
"assets/assets/icons/icon_cellphone_mode.png": "52b2dcc4301267397b54a190722d7fb2",
"assets/assets/icons/icon_menu_appearance.png": "23662f0c978683a2d9871e1906efc7ca",
"assets/assets/icons/icon_radio_button_empty.png": "5143c78008f528a6777c5b37a2a7440a",
"assets/assets/icons/icon_arrow_up.png": "b6e989f8546ac90322708f7e99cfa6aa",
"assets/assets/icons/icon_file_selected.png": "8bd73c11853b84ccc96a1163ce1c688d",
"assets/assets/icons/icon_checks_calendar_grid.png": "b438ee038ab71aefbc4aa05afe965be9",
"assets/assets/icons/icon_cancel.png": "8949b4b8cc75ea39313cf60a792fcfc6",
"assets/assets/icons/icon_close_review.png": "8a08b173809da2b688370debe722b83b",
"assets/assets/icons/icon_upload_doc.png": "4a25be3e02bf1a210fde7500163fb39f",
"assets/assets/icons/icon_close.png": "9f6b03ff079ddc51068e42b6c13e8e14",
"assets/assets/icons/icon_menu_home.png": "a90b08415f21123da65a88e9ec92b204",
"assets/assets/icons/icon_bar_code_grid.png": "11778e1f31ace215322db03a06487e28",
"assets/assets/icons/icon_bottom_bar_code.png": "8301092abedc3623e691c153d2945429",
"assets/assets/icons/icon_camera2_dark.png": "828a579368ec9f1f6362738c77f03b92",
"assets/assets/icons/icon_chat.png": "b06de7e6445573af51493c58715fe41f",
"assets/assets/icons/icon_menu_invoices.png": "cdcf1e67f6692aaac460de93a27cd4d7",
"assets/assets/icons/icon_mandatory.png": "ea2d1618cca75622aca49fd32b63d2ec",
"assets/assets/icons/icon_checks_done_grid.png": "f21adb08abdc3bb544522d43e5d7d908",
"assets/assets/icons/icon_ascending.png": "47688f653e13f11a39d0727ebd408e98",
"assets/assets/icons/icon_checklist_done.png": "4fac26c756449c81d2beeb4034eb73a2",
"assets/assets/icons/icon_menu_logout.png": "e8ac277af42ea5d51a3f115ef6af5b9f",
"assets/assets/icons/icon_menu_language.png": "b868ddabb51ebaa1575ddd07de91f971",
"assets/assets/icons/icon_checks_done.png": "69997cb562bb474e9af6279ad3e989f9",
"assets/assets/icons/icon_plate_grid.png": "33bd67dbe22aa232bfa0c2115623a817",
"assets/assets/icons/icon_edit_image_undo.png": "9da95fc498bd84ba04064e97a68c60aa",
"assets/assets/icons/icon_chat_grid.png": "e5647bd429282d5a8e525cc865ecafaf",
"assets/assets/icons/icon_home_grid.png": "3ffb1716a15b3e603fce464665d9aa06",
"assets/assets/icons/icon_qr_bar_code.png": "f30225f04e4b3fa1ce9a1e6aea0fa68b",
"assets/assets/icons/icon_home_list.png": "fb18e2f38a29e89cb42de9ba9cb938e7",
"assets/assets/icons/icon_menu_change.png": "ee04174f22c08496b77f1b0157581f29",
"assets/assets/icons/icon_services.png": "fc88f65b907a04170f02078a2f6cbc22",
"assets/assets/icons/icon_checklist_yes.png": "21a1d20fe7b5ff644814388aa5302d66",
"assets/assets/icons/icon_dark_mode.png": "9fac7e53153cad1949e4956cb126e46f",
"assets/assets/icons/icon_alert_sync.png": "7c547149c9cac785aa3ff3d5bba54a82",
"assets/assets/icons/icon_light_mode.png": "2e86bf0a317030357be78d1c76d2c941",
"assets/assets/icons/icon_chevron_right.png": "bd2ecc1f8ccf9c6727a78c337fb47c8d",
"assets/assets/icons/icon_checklist_change_operation.png": "9a4aac2f4bf0593ac8be770c20a7edb2",
"assets/assets/icons/icon_sync.png": "4b25586d1e08af940e6d3828e9430232",
"assets/assets/icons/icon_image_ok.png": "824b214c8996f0b15975c5a24489fff5",
"assets/assets/icons/icon_pending_services_white.png": "81747ce1ae0c786eae5c387e0cd23fd6",
"assets/assets/icons/icon_cnh_front.png": "9f208098b0f11b2ecad9e23a693df75b",
"assets/assets/icons/icon_ok_review.png": "9aac33a3d94d770afdf097df313ebdaf",
"assets/assets/icons/icon_file.png": "e3cd8848b6f79ac565a19f38d1d6fc90",
"assets/assets/icons/icon_camera2.png": "e3e4a53d9e35c177fe4d0fe0beeffebc",
"assets/assets/icons/icon_bottom_bar_plate.png": "1d3e57040812dd49ea09927e33aa3671",
"assets/assets/icons/icon_signature.png": "288b0dc1b13d3d4e68daca5318c72bcc",
"assets/assets/icons/icon_checkbox_filled.png": "6f72cc4e0c365092578eae913dedcefa",
"assets/assets/icons/icon_checks_calendar.png": "6ea53e9c974e8e5915657833220a246e",
"assets/assets/icons/icon_checklist_no.png": "aeb6e94829e9693c9e57a2a498bdced1",
"assets/assets/icons/icon_edit_image_draw_off.png": "3aeb3678b8d7d7d533950c2a9cf735e2",
"assets/assets/icons/icon_sync_button.png": "1f410b779652576a91c83aaa391b4517",
"assets/assets/icons/icon_edit_image_text_on.png": "822d59e67615d496148dd147958862af",
"assets/assets/icons/icon_checklist_done_green.png": "1abb9a84da1ee5e0cca877d56ad10086",
"assets/assets/icons/icon_token_answered.png": "9a065647962ca7be13a125d085463877",
"assets/assets/icons/icon_gallery.png": "10bf432b0e53e038fe95709856659961",
"assets/assets/icons/icon_checkbox_empty.png": "b69fc40473c4d81250d51b52ab72d72d",
"assets/assets/icons/icon_checklist_new.png": "367b5d34798322e37c294dd8fd53de52",
"assets/assets/icons/icon_flash_off.png": "95514e40340d11a7da47e171ec541538",
"assets/assets/icons/icon_token_invalid.png": "4a23129b657728fe51b4afac386b68ca",
"assets/assets/icons/icon_doc_nav.png": "82b22664cbb1b06fd51cb5840e3f283a",
"assets/assets/icons/icon_edit_image_draw_on.png": "e7655b23ae0d267976bdd9b1fb34e43d",
"assets/assets/icons/icon_image_nok.png": "5df3d23aef01304934fc0702e52ab43b",
"assets/assets/icons/icon_deleted.png": "cf2078fd04ac3ed04ac20e0b652d596a",
"assets/assets/icons/icon_camera.png": "42894f9c5237f7982161c4bb91f7bdd8",
"assets/assets/icons/icon_required.png": "11d61c36806a83c930bbb5adcca191dc",
"assets/assets/icons/icon_plus_grid.png": "0f901ccff9372049b53fb0d7135d7a2e",
"assets/assets/icons/icon_radio_button_filled.png": "6249fb0d81af69d8534290aeec067ddc",
"assets/assets/icons/icon_syncing.png": "5cc21c09b801ac880d554e61844e1364",
"assets/assets/icons/icon_ok_review_dark.png": "5d7c8658fed80b0d290e92ca3213eaa3",
"assets/assets/icons/icon_descending.png": "9b10c23a85a2c20fc37ac1d20c9add56",
"assets/assets/icons/icon_qr_bar_code_dark.png": "40b9de253bea85ea14cb3d8821af5b4b",
"assets/assets/icons/icon_deleted_dark.png": "28386352b598bf1a6e872a07ecd5e73d",
"assets/assets/icons/icon_bell.png": "770b7af7f08d5d65bc4c57606061d1de",
"assets/assets/icons/icon_checked.png": "29fd06dcfb835b8f3a4cc5b0374a758c",
"assets/assets/icons/icon_menu_help.png": "f4883e1e216619264b99e12996a3f7b9",
"assets/assets/icons/icon_signature_dark.png": "3aa0c47510adab03a60ea283531014bf",
"assets/assets/icons/icon_synced.png": "29619bac915aecf3a8d6069e34a03fa2",
"assets/assets/icons/icon_take_photo.png": "447ee37a4771585591253695cf37f036",
"assets/assets/icons/icon_pending_services_grid.png": "452be1b196eb531adef87b0674f9164e",
"assets/assets/icons/icon_close_review_dark.png": "e1369435f1c648ccc86f8400eee7a2a1",
"assets/assets/icons/icon_edit_image_text_off.png": "affaf136c026310fae430c7cbbd887c1",
"assets/assets/icons/icon_services_grid.png": "cf453edbe4015e03fef473f14594b07c",
"assets/assets/icons/icon_change_camera.png": "a383c43327f3894e12407cf6df321e78",
"assets/assets/icons/icon_flash_on.png": "bb2359f11c79a0ebfcd78ec724023015",
"assets/assets/icons/icon_delete_file.png": "6367f290e37590002124d5890e014e27",
"assets/assets/icons/icon_pending_services_black.png": "b09b36338baaa6273cb0b44f84280d0b",
"assets/assets/icons/icon_arrow_down.png": "aedb363111540e49dd9822ea4a0ce133",
"assets/assets/icons/icon_close_toast.png": "6c5295238d42195a5377b11c5c9834fb",
"assets/assets/fonts/AlbertSans-Italic-VariableFont_wght.ttf": "ba1cf553985326b0620443bb7d60325c",
"assets/assets/fonts/static/AlbertSans-ExtraLightItalic.ttf": "9b855e1730f57bf3240f2ec04eca4ff1",
"assets/assets/fonts/static/AlbertSans-BlackItalic.ttf": "f9df3b4dc98492634ab8eca74aa8ded0",
"assets/assets/fonts/static/AlbertSans-Regular.ttf": "5e8202c18f9b3e1984a2aea4c286fc64",
"assets/assets/fonts/static/AlbertSans-Black.ttf": "7faed5d681770273fc288fa37433adc0",
"assets/assets/fonts/static/AlbertSans-Thin.ttf": "53b7cc60a0948529fc31eeed239a2137",
"assets/assets/fonts/static/AlbertSans-Bold.ttf": "cb38a724dede8ceabe7a5de246707fab",
"assets/assets/fonts/static/AlbertSans-SemiBold.ttf": "e77b476f5d632438878b7884a400b0f9",
"assets/assets/fonts/static/AlbertSans-Italic.ttf": "e2283a5027eafaf9e0c162e5b990dd42",
"assets/assets/fonts/static/AlbertSans-LightItalic.ttf": "c6318cf2594980f6c0e6848d5878dca4",
"assets/assets/fonts/static/AlbertSans-ExtraBoldItalic.ttf": "4065bf84edeb553a40cbbae2ba71c9aa",
"assets/assets/fonts/static/AlbertSans-Light.ttf": "277186d3f6cfe4095298e5a5f7d056a7",
"assets/assets/fonts/static/AlbertSans-MediumItalic.ttf": "c5e1ff16868516fef3e0f653c1eed6cd",
"assets/assets/fonts/static/AlbertSans-Medium.ttf": "917b89a9889326ddcd188aac990867e9",
"assets/assets/fonts/static/AlbertSans-ExtraBold.ttf": "68b836c739c67c42c94e0fa6370377e1",
"assets/assets/fonts/static/AlbertSans-ThinItalic.ttf": "3fcec11a7f373a937a61b88c1b2e0113",
"assets/assets/fonts/static/AlbertSans-ExtraLight.ttf": "8069da9cba9d1ce6930c0408e695be75",
"assets/assets/fonts/static/AlbertSans-BoldItalic.ttf": "cb23385ed1d824fd09f1b16c95316d51",
"assets/assets/fonts/static/AlbertSans-SemiBoldItalic.ttf": "731e13e2e57669fc54bf57a5d2848bc1",
"assets/assets/fonts/AlbertSans-VariableFont_wght.ttf": "d1c03b710a9131f50e98a379dfceac50",
"canvaskit/skwasm.js": "694fda5704053957c2594de355805228",
"canvaskit/skwasm.js.symbols": "262f4827a1317abb59d71d6c587a93e2",
"canvaskit/canvaskit.js.symbols": "48c83a2ce573d9692e8d970e288d75f7",
"canvaskit/skwasm.wasm": "9f0c0c02b82a910d12ce0543ec130e60",
"canvaskit/chromium/canvaskit.js.symbols": "a012ed99ccba193cf96bb2643003f6fc",
"canvaskit/chromium/canvaskit.js": "671c6b4f8fcc199dcc551c7bb125f239",
"canvaskit/chromium/canvaskit.wasm": "b1ac05b29c127d86df4bcfbf50dd902a",
"canvaskit/canvaskit.js": "66177750aff65a66cb07bb44b8c6422b",
"canvaskit/canvaskit.wasm": "1f237a213d7370cf95f443d896176460",
"canvaskit/skwasm.worker.js": "89990e8c92bcb123999aa81f7e203b1c"};
// The application shell files that are downloaded before a service worker can
// start.
const CORE = ["main.dart.js",
"index.html",
"flutter_bootstrap.js",
"assets/AssetManifest.bin.json",
"assets/FontManifest.json"];

// During install, the TEMP cache is populated with the application shell files.
self.addEventListener("install", (event) => {
  self.skipWaiting();
  return event.waitUntil(
    caches.open(TEMP).then((cache) => {
      return cache.addAll(
        CORE.map((value) => new Request(value, {'cache': 'reload'})));
    })
  );
});
// During activate, the cache is populated with the temp files downloaded in
// install. If this service worker is upgrading from one with a saved
// MANIFEST, then use this to retain unchanged resource files.
self.addEventListener("activate", function(event) {
  return event.waitUntil(async function() {
    try {
      var contentCache = await caches.open(CACHE_NAME);
      var tempCache = await caches.open(TEMP);
      var manifestCache = await caches.open(MANIFEST);
      var manifest = await manifestCache.match('manifest');
      // When there is no prior manifest, clear the entire cache.
      if (!manifest) {
        await caches.delete(CACHE_NAME);
        contentCache = await caches.open(CACHE_NAME);
        for (var request of await tempCache.keys()) {
          var response = await tempCache.match(request);
          await contentCache.put(request, response);
        }
        await caches.delete(TEMP);
        // Save the manifest to make future upgrades efficient.
        await manifestCache.put('manifest', new Response(JSON.stringify(RESOURCES)));
        // Claim client to enable caching on first launch
        self.clients.claim();
        return;
      }
      var oldManifest = await manifest.json();
      var origin = self.location.origin;
      for (var request of await contentCache.keys()) {
        var key = request.url.substring(origin.length + 1);
        if (key == "") {
          key = "/";
        }
        // If a resource from the old manifest is not in the new cache, or if
        // the MD5 sum has changed, delete it. Otherwise the resource is left
        // in the cache and can be reused by the new service worker.
        if (!RESOURCES[key] || RESOURCES[key] != oldManifest[key]) {
          await contentCache.delete(request);
        }
      }
      // Populate the cache with the app shell TEMP files, potentially overwriting
      // cache files preserved above.
      for (var request of await tempCache.keys()) {
        var response = await tempCache.match(request);
        await contentCache.put(request, response);
      }
      await caches.delete(TEMP);
      // Save the manifest to make future upgrades efficient.
      await manifestCache.put('manifest', new Response(JSON.stringify(RESOURCES)));
      // Claim client to enable caching on first launch
      self.clients.claim();
      return;
    } catch (err) {
      // On an unhandled exception the state of the cache cannot be guaranteed.
      console.error('Failed to upgrade service worker: ' + err);
      await caches.delete(CACHE_NAME);
      await caches.delete(TEMP);
      await caches.delete(MANIFEST);
    }
  }());
});
// The fetch handler redirects requests for RESOURCE files to the service
// worker cache.
self.addEventListener("fetch", (event) => {
  if (event.request.method !== 'GET') {
    return;
  }
  var origin = self.location.origin;
  var key = event.request.url.substring(origin.length + 1);
  // Redirect URLs to the index.html
  if (key.indexOf('?v=') != -1) {
    key = key.split('?v=')[0];
  }
  if (event.request.url == origin || event.request.url.startsWith(origin + '/#') || key == '') {
    key = '/';
  }
  // If the URL is not the RESOURCE list then return to signal that the
  // browser should take over.
  if (!RESOURCES[key]) {
    return;
  }
  // If the URL is the index.html, perform an online-first request.
  if (key == '/') {
    return onlineFirst(event);
  }
  event.respondWith(caches.open(CACHE_NAME)
    .then((cache) =>  {
      return cache.match(event.request).then((response) => {
        // Either respond with the cached resource, or perform a fetch and
        // lazily populate the cache only if the resource was successfully fetched.
        return response || fetch(event.request).then((response) => {
          if (response && Boolean(response.ok)) {
            cache.put(event.request, response.clone());
          }
          return response;
        });
      })
    })
  );
});
self.addEventListener('message', (event) => {
  // SkipWaiting can be used to immediately activate a waiting service worker.
  // This will also require a page refresh triggered by the main worker.
  if (event.data === 'skipWaiting') {
    self.skipWaiting();
    return;
  }
  if (event.data === 'downloadOffline') {
    downloadOffline();
    return;
  }
});
// Download offline will check the RESOURCES for all files not in the cache
// and populate them.
async function downloadOffline() {
  var resources = [];
  var contentCache = await caches.open(CACHE_NAME);
  var currentContent = {};
  for (var request of await contentCache.keys()) {
    var key = request.url.substring(origin.length + 1);
    if (key == "") {
      key = "/";
    }
    currentContent[key] = true;
  }
  for (var resourceKey of Object.keys(RESOURCES)) {
    if (!currentContent[resourceKey]) {
      resources.push(resourceKey);
    }
  }
  return contentCache.addAll(resources);
}
// Attempt to download the resource online before falling back to
// the offline cache.
function onlineFirst(event) {
  return event.respondWith(
    fetch(event.request).then((response) => {
      return caches.open(CACHE_NAME).then((cache) => {
        cache.put(event.request, response.clone());
        return response;
      });
    }).catch((error) => {
      return caches.open(CACHE_NAME).then((cache) => {
        return cache.match(event.request).then((response) => {
          if (response != null) {
            return response;
          }
          throw error;
        });
      });
    })
  );
}
