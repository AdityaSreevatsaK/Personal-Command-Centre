// Exact reviewed festival pictures and their SHA-256 digests. Names must match
// packages/shared-core/festival-assets.ts; tests/homepage-sky.test.cjs checks both.
export const festivalAssets=Object.freeze({
 "festival-akshaya-tritiya.webp":"9e88a1fbec684de39815155937f78b45e61660d0c0f1edda92fb3a9e4e5c8c35",
 "festival-ayudha-puja.webp":"ae0dbde10a60987fd32d168a38c8f7a727c022f730fe5b9db0450e640ead52ae",
 "festival-bali-padyami.webp":"3488ce4958a1aaeb84f2a181dcc71277c9fd10f36c7dafec495d494e7af64675",
 "festival-christmas.webp":"1da10e90a454e708cccbfb49f6145e464079ac8b227de670847ddee5cf8716b8",
 "festival-deepavali.webp":"dea44cfb344c7f683a7de9c9a6f84cc53dea04221e857cd855419c93fbf47af8",
 "festival-eid-al-adha.webp":"5576820da43e2914ea044040f220c7cfd32564329fb10f7fe411dfc247afab07",
 "festival-eid-al-fitr.webp":"37fd907edc196b90033ffd34b464f8d2c267809a427281077e0f729c4cdc11ff",
 "festival-eid-milad.webp":"1869f568bed5947f8613d8dbf8f2a8cf9edd6f8395b1b9d746ea423e3adce46d",
 "festival-ganesha-chaturthi.webp":"a8ace74c14eda58bf9e1af79ba3536e1839251c2d295de14881062aa97e93c3a",
 "festival-good-friday.webp":"3f92ee04b083e03bfc5ee08985052326a289cbeeae7457d5cfe343b8daf8a66c",
 "festival-gowri-habba.webp":"f28e18b44fefcd4ea773b6e93b2693b478c4f541eff69bc8848916e9fdb8b274",
 "festival-guru-purnima.webp":"4db733baec2266ebf41835bfd1b73c0d2033611e5ffe162aa40fc75bd594c8a6",
 "festival-hanuma-jayanti.webp":"27d35185b68d57aa594917d5a38a5e399cec125b32700073966edf2e199d1ac1",
 "festival-holi.webp":"f83b7f28952e14e81eb1f73e927defef83cc0c066fdad5f287bf7cb2ca530655",
 "festival-krishna-janmashtami.webp":"b750b29adba9b819c38d914250a1670c7345e88cb491f53bf4e4f564efd98c7d",
 "festival-maha-shivaratri.webp":"6b6fded153a0772eb9b05f04e59dc6a1590520fbbc1e1f51f4ca1b3549d91592",
 "festival-mahavira-jayanti.webp":"260f256da5b3ba74fd7c3864af4bc3f653889d4317b3be55d42633631daa22ca",
 "festival-makara-sankranti.webp":"8b6ae4297745ff2dd3018729afeac09d004863eb96ca88b2b20252f902e95fd0",
 "festival-muharram.webp":"eb51975f0ade00ec490c2ef7486ef5f97b5a90e54aa61824439cabcb66c2b868",
 "festival-nagara-panchami.webp":"c4b844503f090d1decf8a1269540b55b1b4ddfa9a03514ed41c27a35eafac1ff",
 "festival-naraka-chaturdashi.webp":"6df7aa58549d162b52b36a4306f196fcc0ca0b04fbff5d4cfcc3d88055123114",
 "festival-navaratri.webp":"b5128b9a81ecb61bec48665859cf2b65acad2608c35f1115a1b76fdda8559031",
 "festival-raksha-bandhan.webp":"ca67f3dfebe89bed5f2675488bc99e77cfbcb0de0ecf9c6af5a1cc861cc52579",
 "festival-rama-navami.webp":"34b07a848f5c5e61c2ba6dca10b76fbaffd4a5bdaad7adf5b70ae53c58971f99",
 "festival-ugadi.webp":"e40da15b4293d8d10e7750245235ac553fc56f43d52eae6703bcba8077334599",
 "festival-vaikuntha-ekadashi.webp":"604ef47279669500fcb42785b63ed719c76f171159b8003ce6b0d5ccd4693611",
 "festival-varalakshmi.webp":"d13ba91829ef97091dcef47ed39bddb6cc98deaf4665b704d6430bc74e6bc9d2",
 "festival-vijayadashami.webp":"454df90c7c434c5779d142cd32ee16d56de446771b6c41ccd1e37d5749cfdf0b"
});
export const festivalPaths=prefix=>Object.keys(festivalAssets).map(name=>prefix+name);
