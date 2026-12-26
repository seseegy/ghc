/// Diagram Mermaid menjadi data yang bisa digambar: alur (`flowchart`, `graph`), keadaan (`stateDiagram`), dan urutan
/// (`sequenceDiagram`). Yang lain, atau yang memuat baris tak dikenal, tetap tampil sebagai kode.
library;

sealed class Diagram {
  const Diagram();
}

enum BentukSimpul { kotak, bulat, stadion, lingkaran, wajik, silinder, segiEnam, titikAwal }

enum RupaGaris { biasa, putus, tebal }

class SimpulDiagram {
  SimpulDiagram(this.id, this.teks, this.bentuk);
  final String id;
  String teks;
  BentukSimpul bentuk;
}

class SisiDiagram {
  const SisiDiagram(this.dari, this.ke, {this.teks = '', this.rupa = RupaGaris.biasa, this.panah = true, this.panahBalik = false});
  final String dari, ke, teks;
  final RupaGaris rupa;
  final bool panah, panahBalik;
}

class KelompokDiagram {
  KelompokDiagram(this.judul);
  final String judul;
  final anggota = <String>{};
}

class Alur extends Diagram {
  Alur({required this.mendatar, this.terbalik = false});
  final bool mendatar, terbalik;
  final simpul = <String, SimpulDiagram>{};
  final sisi = <SisiDiagram>[];
  final kelompok = <KelompokDiagram>[];
}

sealed class LangkahUrutan {
  const LangkahUrutan();
}

class PesanUrutan extends LangkahUrutan {
  const PesanUrutan(this.dari, this.ke, this.teks, {this.putus = false, this.panah = true, this.gagal = false});
  final String dari, ke, teks;
  final bool putus, panah, gagal;
}

class CatatanUrutan extends LangkahUrutan {
  const CatatanUrutan(this.dari, this.ke, this.teks, this.sisi);
  final String dari, ke, teks;

  /// -1 di kiri, 0 di atas keduanya, 1 di kanan.
  final int sisi;
}

class PembatasUrutan extends LangkahUrutan {
  const PembatasUrutan(this.teks);
  final String teks;
}

class Urutan extends Diagram {
  final peserta = <String, String>{};
  final langkah = <LangkahUrutan>[];
}

String _bersih(String s) {
  var x = s.trim();
  if (x.length >= 2 && (x.startsWith('"') && x.endsWith('"') || x.startsWith("'") && x.endsWith("'"))) x = x.substring(1, x.length - 1);
  if (x.length >= 2 && x.startsWith('`') && x.endsWith('`')) x = x.substring(1, x.length - 1);
  return x.replaceAll(RegExp(r'<br\s*/?>', caseSensitive: false), '\n').replaceAll(r'\n', '\n').replaceAll(RegExp(r'</?(?:b|i|strong|em|code|small|sub|sup)>', caseSensitive: false), '').replaceAll('#quot;', '"').replaceAll('#35;', '#').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('**', '').trim();
}

/// Null kalau jenisnya belum bisa digambar.
Diagram? uraikanDiagram(String teks) {
  if (teks.length > 20000) return null;
  final semua = teks.replaceAll('\r\n', '\n').split('\n');
  var i = 0;
  while (i < semua.length && semua[i].trim().isEmpty) {
    i++;
  }
  if (i < semua.length && semua[i].trim() == '---') {
    final j = semua.indexWhere((x) => x.trim() == '---', i + 1);
    if (j < 0) return null;
    i = j + 1;
  }
  final baris = [for (final x in semua.skip(i)) x.replaceFirst(RegExp(r'%%.*$'), '').trim()]..removeWhere((x) => x.isEmpty);
  if (baris.isEmpty) return null;
  var kepala = baris.removeAt(0);
  if (kepala.indexOf(';') case final k when k > 0) {
    baris.insert(0, kepala.substring(k + 1).trim());
    kepala = kepala.substring(0, k).trim();
  }
  final alur = RegExp(r'^(?:graph|flowchart(?:-elk)?)(?:\s+(TB|TD|BT|LR|RL))?$').firstMatch(kepala);
  if (alur != null) return _alur(baris, alur[1] ?? 'TB');
  if (RegExp(r'^stateDiagram(?:-v2)?$').hasMatch(kepala)) return _keadaan(baris);
  if (kepala == 'sequenceDiagram') return _urutan(baris);
  return null;
}

final _id = RegExp(r'[\p{L}\p{N}_](?:[\p{L}\p{N}_]|[-.](?=[\p{L}\p{N}_]))*', unicode: true);
const _bentuk = [
  ('(((', ')))', BentukSimpul.lingkaran),
  ('((', '))', BentukSimpul.lingkaran),
  ('([', '])', BentukSimpul.stadion),
  ('[(', ')]', BentukSimpul.silinder),
  ('[[', ']]', BentukSimpul.kotak),
  ('[/', '/]', BentukSimpul.kotak),
  (r'[\', r'\]', BentukSimpul.kotak),
  ('[/', r'\]', BentukSimpul.kotak),
  (r'[\', '/]', BentukSimpul.kotak),
  ('{{', '}}', BentukSimpul.segiEnam),
  ('[', ']', BentukSimpul.kotak),
  ('(', ')', BentukSimpul.bulat),
  ('{', '}', BentukSimpul.wajik),
  ('>', ']', BentukSimpul.kotak),
];
final _sambungan = RegExp(r'\s*(<)?(-\.+-|-{2,}|={2,}|~{3,})(>|[ox](?=\s))?');
final _berteks = RegExp(r'\s*(<)?(--|==|-\.)\s*(?!-|=|\.)(.+?)\s*(-{2,}|={2,}|\.+-)(>|[ox](?=\s))?(?=\s|$|[\p{L}\p{N}_])', unicode: true);
final _abaikan = RegExp(r'^(?:classDef|class|style|linkStyle|click|direction|accTitle|accDescr|title)\b');

Alur? _alur(List<String> baris, String arah) {
  final d = Alur(mendatar: arah == 'LR' || arah == 'RL', terbalik: arah == 'BT' || arah == 'RL');
  final tumpuk = <KelompokDiagram>[];
  for (final b in baris) {
    for (final s in _pecah(b)) {
      if (_abaikan.hasMatch(s)) continue;
      if (s == 'end') {
        if (tumpuk.isEmpty) return null;
        tumpuk.removeLast();
        continue;
      }
      if (RegExp(r'^subgraph\b').hasMatch(s)) {
        final sisa = s.substring(8).trim();
        final m = RegExp(r'^\S+\s*\[(.*)\]$').firstMatch(sisa);
        final k = KelompokDiagram(_bersih(m?[1] ?? sisa));
        d.kelompok.add(k);
        tumpuk.add(k);
        continue;
      }
      if (!_pernyataan(d, s, tumpuk)) return null;
    }
  }
  // Panah ke nama subgraph tidak punya tempat yang jelas di gambar ini.
  if (d.simpul.isEmpty || d.simpul.length > 60 || d.sisi.length > 120) return null;
  return d;
}

/// Titik koma memisahkan pernyataan, kecuali di dalam tanda kutip atau kurung.
Iterable<String> _pecah(String b) sync* {
  var kutip = false, n = 0, awal = 0;
  for (var i = 0; i < b.length; i++) {
    final c = b[i];
    if (c == '"') kutip = !kutip;
    if (kutip) continue;
    if ('[({'.contains(c)) n++;
    if ('])}'.contains(c)) n--;
    if (c == ';' && n <= 0) {
      if (b.substring(awal, i).trim() case final x when x.isNotEmpty) yield x;
      awal = i + 1;
    }
  }
  if (b.substring(awal).trim() case final x when x.isNotEmpty) yield x;
}

bool _pernyataan(Alur d, String s, List<KelompokDiagram> tumpuk) {
  var i = 0;
  void spasi() {
    while (i < s.length && s[i] == ' ') {
      i++;
    }
  }

  /// Satu simpul, dengan bentuknya kalau disebut.
  String? simpul() {
    spasi();
    final m = _id.matchAsPrefix(s, i);
    if (m == null) return null;
    final id = m[0]!;
    i = m.end;
    String? teks;
    var bentuk = BentukSimpul.kotak;
    for (final (buka, tutup, x) in _bentuk) {
      if (!s.startsWith(buka, i)) continue;
      final awal = i + buka.length;
      // Teks di dalam kutip boleh memuat kurung penutupnya.
      final kutip = awal < s.length && s[awal] == '"' ? s.indexOf('"', awal + 1) : -1;
      final j = s.indexOf(tutup, kutip < 0 ? awal : kutip);
      if (j < 0) continue;
      teks = _bersih(s.substring(awal, j));
      bentuk = x;
      i = j + tutup.length;
      break;
    }
    if (teks == null && i < s.length && '[({@'.contains(s[i])) return null;
    if (s.startsWith(':::', i)) i = _id.matchAsPrefix(s, i + 3)?.end ?? i;
    final ada = d.simpul[id] ??= SimpulDiagram(id, id, BentukSimpul.kotak);
    if (teks != null) {
      ada
        ..teks = teks
        ..bentuk = bentuk;
    }
    for (final k in tumpuk) {
      k.anggota.add(id);
    }
    return id;
  }

  List<String>? serangkai() {
    final out = <String>[];
    while (true) {
      final x = simpul();
      if (x == null) return null;
      out.add(x);
      spasi();
      if (i >= s.length || s[i] != '&') return out;
      i++;
    }
  }

  var kiri = serangkai();
  if (kiri == null) return false;
  while (true) {
    spasi();
    if (i >= s.length) return true;
    var teks = '';
    var m = _sambungan.matchAsPrefix(s, i);
    // `--` tanpa ujung adalah awal dari `-- teks -->`.
    if (m != null && m[3] == null && m[2]!.length == 2 && !m[2]!.startsWith('-.')) m = null;
    final String garis;
    final bool panah, balik;
    if (m != null) {
      i = m.end;
      garis = m[2]!;
      panah = m[3] != null;
      balik = m[1] != null;
      spasi();
      if (i < s.length && s[i] == '|') {
        final j = s.indexOf('|', i + 1);
        if (j < 0) return false;
        teks = _bersih(s.substring(i + 1, j));
        i = j + 1;
      }
    } else {
      final t = _berteks.matchAsPrefix(s, i);
      if (t == null) return false;
      i = t.end;
      garis = t[2]!;
      teks = _bersih(t[3]!);
      panah = t[5] != null;
      balik = t[1] != null;
    }
    final kanan = serangkai();
    if (kanan == null) return false;
    // `~~~` hanya mengatur letak dan tidak digambar.
    if (!garis.startsWith('~')) {
      for (final a in kiri!) {
        for (final b in kanan) {
          d.sisi.add(SisiDiagram(a, b, teks: teks, rupa: garis.startsWith('=') ? RupaGaris.tebal : (garis.startsWith('-.') ? RupaGaris.putus : RupaGaris.biasa), panah: panah, panahBalik: balik));
        }
      }
    }
    kiri = kanan;
  }
}

Alur? _keadaan(List<String> baris) {
  var mendatar = false;
  final awal = <SimpulDiagram>[];
  final sisi = <SisiDiagram>[];
  final semua = <String, SimpulDiagram>{};
  SimpulDiagram s(String id) => semua[id] ??= SimpulDiagram(id, id, BentukSimpul.bulat);
  for (final b in baris) {
    if (RegExp(r'^direction\s+(LR|RL)$').hasMatch(b)) {
      mendatar = true;
      continue;
    }
    if (_abaikan.hasMatch(b)) continue;
    if (RegExp(r'^state\s+"(.*)"\s+as\s+(\S+)$').firstMatch(b) case final m?) {
      s(m[2]!).teks = _bersih(m[1]!);
      continue;
    }
    if (RegExp(r'^state\s+(\S+)\s+<<(choice|fork|join)>>$').firstMatch(b) case final m?) {
      s(m[1]!)
        ..teks = m[2] == 'choice' ? '?' : ''
        ..bentuk = m[2] == 'choice' ? BentukSimpul.wajik : BentukSimpul.kotak;
      continue;
    }
    if (RegExp(r'^(\[\*\]|[^\s:]+)\s*-->\s*(\[\*\]|[^\s:]+)\s*(?::\s*(.*))?$').firstMatch(b) case final m?) {
      final dari = m[1] == '[*]' ? '[awal]' : m[1]!, ke = m[2] == '[*]' ? '[akhir]' : m[2]!;
      for (final x in [dari, ke]) {
        final y = s(x);
        if (x == '[awal]' || x == '[akhir]') {
          y
            ..teks = ''
            ..bentuk = BentukSimpul.titikAwal;
          awal.add(y);
        }
      }
      sisi.add(SisiDiagram(dari, ke, teks: _bersih(m[3] ?? '')));
      continue;
    }
    if (RegExp(r'^([^\s:]+)\s*:\s*(.+)$').firstMatch(b) case final m?) {
      s(m[1]!).teks = _bersih(m[2]!);
      continue;
    }
    if (RegExp(r'^[\w-]+$').hasMatch(b)) {
      s(b);
      continue;
    }
    // Keadaan bersarang dan catatan belum digambar.
    return null;
  }
  if (semua.isEmpty || semua.length > 60 || sisi.length > 120) return null;
  return Alur(mendatar: mendatar)
    ..simpul.addAll(semua)
    ..sisi.addAll(sisi);
}

final _pesan = RegExp(r'^(.+?)\s*(<<)?(-{1,2})(>>|>|x|\))\s*[+-]?\s*(.+?)\s*:\s*(.*)$');

Urutan? _urutan(List<String> baris) {
  final d = Urutan();
  var nomor = 0, bernomor = false;
  void ada(String id) => d.peserta.putIfAbsent(id, () => id);
  for (final b in baris) {
    if (_abaikan.hasMatch(b) || RegExp(r'^(?:activate|deactivate|destroy|link|links)\b').hasMatch(b)) continue;
    if (RegExp(r'^autonumber\b').hasMatch(b)) {
      bernomor = true;
      continue;
    }
    if (RegExp(r'^(?:create\s+)?(?:participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$').firstMatch(b) case final m?) {
      d.peserta[m[1]!] = _bersih(m[2] ?? m[1]!);
      continue;
    }
    if (RegExp(r'^note\s+(left of|right of|over)\s+([^:]+?)\s*:\s*(.*)$', caseSensitive: false).firstMatch(b) case final m?) {
      final siapa = m[2]!.split(',').map((x) => x.trim()).toList();
      siapa.forEach(ada);
      d.langkah.add(CatatanUrutan(siapa.first, siapa.last, _bersih(m[3]!), switch (m[1]!.toLowerCase()) { 'left of' => -1, 'right of' => 1, _ => 0 }));
      continue;
    }
    if (RegExp(r'^(loop|alt|opt|par|critical|break|else|and|option)\b\s*(.*)$').firstMatch(b) case final m?) {
      d.langkah.add(PembatasUrutan([m[1]!, if (m[2]!.isNotEmpty) _bersih(m[2]!)].join(' · ')));
      continue;
    }
    if (RegExp(r'^(?:rect|box)\b').hasMatch(b)) continue;
    if (b == 'end') {
      d.langkah.add(const PembatasUrutan(''));
      continue;
    }
    if (_pesan.firstMatch(b) case final m?) {
      ada(m[1]!);
      ada(m[5]!);
      nomor++;
      d.langkah.add(PesanUrutan(m[1]!, m[5]!, '${bernomor ? '$nomor. ' : ''}${_bersih(m[6]!)}', putus: m[3]!.length == 2, panah: m[4] != '>', gagal: m[4] == 'x'));
      continue;
    }
    return null;
  }
  if (d.peserta.isEmpty || d.peserta.length > 12 || d.langkah.length > 150) return null;
  return d;
}
