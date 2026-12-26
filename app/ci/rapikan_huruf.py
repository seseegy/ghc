"""Mengecilkan huruf bawaan app tanpa mengubah bentuknya: nama glif dan ragam yang tidak dipakai dibuang.

    python3 -m pip install fonttools
    python3 app/ci/rapikan_huruf.py app/huruf/*.ttf

Semua karakternya tetap ada, kecuali ExtraBold. Tebal itu hanya dipakai untuk angka kredit (Huruf.angka), jadi isinya
cukup karakter dasar. Lisensi OFL mengizinkan perubahan ini, dan kedua huruf tidak punya nama yang dilindungi.
"""
import sys

from fontTools import subset
from fontTools.ttLib import TTFont

RAGAM = ["calt", "case", "ccmp", "kern", "liga", "locl", "mark", "mkmk", "tnum", "zero"]

for berkas in sys.argv[1:]:
    huruf = TTFont(berkas, recalcTimestamp=False)
    kar = set(huruf.getBestCmap())
    if "ExtraBold" in berkas:
        kar &= {*range(0x20, 0x7F), 0xA0, 0x2212, 0x221E}
    pilihan = subset.Options(glyph_names=False, layout_features=RAGAM, name_IDs=["*"], name_languages=["*"], notdef_outline=True)
    s = subset.Subsetter(pilihan)
    s.populate(unicodes=kar)
    s.subset(huruf)
    huruf.save(berkas)
    print(berkas, len(kar), "karakter")
