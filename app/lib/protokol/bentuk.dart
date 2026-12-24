/// Pemeriksa bentuk pesan, pasangan dari `packages/link/src/hp/bentuk.ts`. Kolom yang tidak dikenal dibuang, jadi versi
/// lama dan baru tetap bisa berbicara. Yang diterima selalu berupa salinan yang sudah bersih.
library;

typedef Isi = Map<String, Object?>;

class BentukSalah implements Exception {
  /// Letak kolom yang salah, tanpa isinya.
  const BentukSalah(this.letak, this.mau);
  final String letak, mau;
  @override
  String toString() => '${letak.isEmpty ? 'pesan' : letak}: $mau';
}

typedef Bentuk = Object? Function(Object? v, String di);

/// Kolom yang boleh tidak ada.
class Boleh {
  const Boleh(this.bentuk);
  final Bentuk bentuk;
}

Boleh boleh(Bentuk b) => Boleh(b);

Bentuk teks(int paling, [int sedikit = 0]) => (v, di) {
      if (v is! String) throw BentukSalah(di, 'harus tulisan');
      if (v.length < sedikit || v.length > paling) throw BentukSalah(di, 'panjangnya $sedikit sampai $paling');
      return v;
    };

final _id = RegExp(r'^[A-Za-z0-9][A-Za-z0-9_-]*$');

/// Id tidak pernah memuat pemisah path.
Bentuk id([int paling = 80]) => (v, di) {
      if (v is! String || v.length > paling || !_id.hasMatch(v)) throw BentukSalah(di, 'harus id');
      return v;
    };

const _aman = 9007199254740991;

Bentuk angka([num sedikit = -_aman, num paling = _aman]) => (v, di) {
      if (v is! num || !v.isFinite || v < sedikit || v > paling) throw BentukSalah(di, 'harus angka $sedikit sampai $paling');
      return v;
    };

Bentuk bulat([int sedikit = 0, int paling = _aman]) => (v, di) {
      if (v is! num || !v.isFinite || v != v.truncateToDouble()) throw BentukSalah(di, 'harus bilangan bulat');
      if (v < sedikit || v > paling) throw BentukSalah(di, 'harus angka $sedikit sampai $paling');
      return v.toInt();
    };

Object? yaTidak(Object? v, String di) => v is bool ? v : throw BentukSalah(di, 'harus true atau false');

Bentuk salahSatu(List<Object> semua) => (v, di) => semua.contains(v) ? v : throw BentukSalah(di, 'harus salah satu dari ${semua.join(', ')}');

Bentuk kosong(Bentuk b) => (v, di) => v == null ? null : b(v, di);

Bentuk daftar(Bentuk b, [int paling = 100000]) => (v, di) {
      if (v is! List) throw BentukSalah(di, 'harus daftar');
      if (v.length > paling) throw BentukSalah(di, 'paling banyak $paling');
      return [for (var i = 0; i < v.length; i++) b(v[i], '$di[$i]')];
    };

Bentuk sepasang(Bentuk a, Bentuk b) => (v, di) {
      if (v is! List || v.length != 2) throw BentukSalah(di, 'harus sepasang');
      return [a(v[0], '$di[0]'), b(v[1], '$di[1]')];
    };

Object? bebas(Object? v, String di) => v;

/// [kolom] berisi [Bentuk] untuk yang wajib dan [Boleh] untuk yang tidak.
Isi Function(Object?, String) benda(Map<String, Object> kolom) {
  final semua = kolom.entries.toList();
  return (v, di) {
    if (v is! Map) throw BentukSalah(di, 'harus objek');
    final out = <String, Object?>{};
    for (final MapEntry(key: k, value: f) in semua) {
      final sini = di.isEmpty ? k : '$di.$k';
      final ada = v.containsKey(k);
      if (f is Boleh) {
        if (ada) out[k] = f.bentuk(v[k], sini);
      } else {
        if (!ada) throw BentukSalah(sini, 'tidak ada');
        out[k] = (f as Bentuk)(v[k], sini);
      }
    }
    return out;
  };
}

/// Pesan yang jenisnya ditentukan satu kolom, `t` atau `k`.
class Jenis {
  Jenis(this.kunci, Map<String, Map<String, Object>> tabel) : _bentuk = {for (final e in tabel.entries) e.key: benda(e.value)};
  final String kunci;
  final Map<String, Isi Function(Object?, String)> _bentuk;
  Iterable<String> get nama => _bentuk.keys;

  Isi call(Object? v, String di) {
    if (v is! Map) throw BentukSalah(di, 'harus objek');
    final j = v[kunci];
    final b = _bentuk[j];
    if (b == null) throw BentukSalah(di.isEmpty ? kunci : '$di.$kunci', 'jenis tidak dikenal');
    return {kunci: j, ...b(v, di)};
  }
}
