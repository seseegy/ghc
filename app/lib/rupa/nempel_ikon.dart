/// Rupa Nempel di ikon app, satu per suasana. Satu huruf satu piksel 5 x 5 dp di kanvas ikon 108 dp, warnanya sama dengan
/// Nempel di latar gelap. `L` kelopak mata: gelap di ikon berwarna, dan tetap terisi di lapis satu warna.
///
/// Gambar di `res/drawable/ic_depan*.xml` dan `ic_satu_warna*.xml` dibuat dari sini. Setelah mengubahnya, jalankan
/// `flutter test --dart-define=TULIS=true test/ikon_test.dart`.
library;

import 'nempel_gerak.dart';

typedef RupaIkon = ({double x, double y, List<String> piksel});

const rupaIkon = <String, RupaIkon>{
  'semangat': (
    x: 29,
    y: 31.5,
    piksel: [
      'TTT....TTT',
      'TTT....TTT',
      '223....567',
      '2234455667',
      '2WP4455PW7',
      '2WW4556WW7',
      '3344PP6778',
      '.44556677.',
      '.FF...FF..',
    ],
  ),
  'lesu': (
    x: 24,
    y: 29,
    piksel: [
      '..22....55..',
      '.1223..5566.',
      'TT23344556TT',
      'TT23345566TT',
      'T.3LL45LL6.T',
      '..3WP45PW7..',
      '..34455667..',
      '..344PP677..',
      '...455667...',
      '...FF..FF...',
    ],
  ),
  'ngantuk': (
    x: 24,
    y: 24,
    piksel: [
      '.....ZZZZ...',
      '.......Z....',
      '......Z.....',
      'TTT..ZZZZ...',
      'TTT.........',
      '1223344556TT',
      '1233445567TT',
      '2PPP45PPP7..',
      '2344PP6678..',
      '.44556677...',
      '..FF..FF....',
    ],
  ),
  'pingsan': (
    x: 24,
    y: 29,
    piksel: [
      '..22....55..',
      '.1223..5566.',
      'T1233445567T',
      'T2W3W45W6W7T',
      'T23W4455W67T',
      'T2W3W45W6W7T',
      'T.34PPPP67.T',
      '..3445cc77..',
      '...455cc7...',
      '...FF..FF...',
    ],
  ),
};

/// Deret piksel berwarna sama, dalam satuan kanvas 108 dp, baris demi baris.
Iterable<({String huruf, double x, double y, double lebar})> deretIkon(String nama) sync* {
  final r = rupaIkon[nama]!;
  for (final (i, b) in r.piksel.indexed) {
    for (var a = 0; a < b.length;) {
      var z = a + 1;
      while (z < b.length && b[z] == b[a]) {
        z++;
      }
      if (b[a] != '.') yield (huruf: b[a], x: r.x + a * 5, y: r.y + i * 5, lebar: (z - a) * 5);
      a = z;
    }
  }
}

int warnaIkon(String huruf) => warnaNempel(huruf == 'L' ? 'P' : huruf, true, CatNempel.biasa);
