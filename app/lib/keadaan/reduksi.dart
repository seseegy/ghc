/// Salinan satu chat di HP: bagaimana setiap pesan dari layanan mengubah yang tampil. Aturannya sama dengan `Cermin` di
/// `packages/link/src/hp/cermin.ts`, dan `test/fixtures/hp/cermin.json` membuktikannya. Tidak memakai jam, jaringan,
/// atau berkas, jadi semua keadaan layar bisa diuji dengan daftar pesan saja.
library;

import '../protokol/pesan.dart';

class LangkahBuka {
  LangkahBuka(this.judul, this.alat, this.waktu, this.keluaran);
  final String judul, alat;
  final int waktu;
  String keluaran;
}

/// Yang berubah oleh satu pesan, supaya layar hanya menggambar ulang bagiannya.
enum Berubah { tidak, isi, hidup, tulisan }

class KeadaanChat {
  KeadaanChat(this.chat);
  final String chat;

  /// Entri yang sudah tetap, urut dari yang terlama.
  List<Entri> entri = [];
  Hidup hidup = const Hidup({'phase': 'idle'});
  Setelan? setelan;
  final buka = <String, LangkahBuka>{};
  String tulisan = '', pikiran = '';
  Tanya? tanya;

  /// Pertanyaan terakhir yang ditutup, untuk "sudah dijawab dari perangkat lain".
  Isi? tertutup;
  List<Antre> antrean = const [];
  final latar = <int, KerjaLatar>{};
  final subagent = <String, Subagent>{};
  ({String perintah, String ekor})? tes;

  /// Tahap setiap pesan yang dikirim: saved, read, atau returned.
  final tahap = <String, ({String tahap, String? e})>{};
  final kabar = <({String kode, String teks})>[];
  List<({String text, String from})> saran = const [];
  bool terminal = false, adaLama = false;

  /// `snapshot` sudah datang, jadi keadaan hidupnya lengkap.
  bool siap = false;

  /// Entri yang tidak nyambung dengan sebelumnya; harus selalu nol.
  int lompat = 0;

  String? get ujung => entri.isEmpty ? null : entri.last.e;
  bool get bekerja => !const {'idle', 'cut'}.contains(hidup.fase);

  Berubah terapkan(Isi m) {
    if (m['chat'] != chat) return Berubah.tidak;
    switch (m['t']) {
      case 'reset':
        final i = m['tip'] == null ? -1 : entri.indexWhere((x) => x.e == m['tip']);
        entri = entri.sublist(0, i + 1);
        return Berubah.isi;
      case 'entry':
        final x = Entri(m);
        final i = entri.lastIndexWhere((y) => y.e == x.e);
        if (i >= 0) {
          entri = [...entri]..[i] = x;
        } else {
          if (entri.isNotEmpty && x.induk != ujung) lompat++;
          entri = [...entri, x];
        }
        if (x.isi.any((b) => const {'text', 'call', 'thought'}.contains(b.k))) tulisan = pikiran = '';
        if (x.isi.any((b) => b.k == 'user')) saran = const [];
        return Berubah.isi;
      case 'snapshot':
        final l = m['live']! as Isi;
        hidup = _keadaan(l);
        setelan = Setelan(m['set']! as Isi);
        buka
          ..clear()
          ..addEntries([
            for (final c in (l['open']! as List).cast<Isi>()) MapEntry(c['call'] as String, LangkahBuka(c['title'] as String, c['tool'] as String, c['at'] as int, c['out'] as String? ?? '')),
          ]);
        tulisan = l['text']! as String;
        pikiran = l['thought'] as String? ?? '';
        tanya = l['question'] == null ? null : Tanya(l['question']! as Isi);
        antrean = (l['queue']! as List).cast();
        latar
          ..clear()
          ..addEntries([for (final j in (l['jobs']! as List).cast<Isi>()) MapEntry(j['id']! as int, KerjaLatar(j))]);
        subagent
          ..clear()
          ..addEntries([for (final a in (l['agents']! as List).cast<Isi>()) MapEntry(a['id']! as String, Subagent(a))]);
        tes = switch (l['tests']) { final Map t => (perintah: t['command'] as String, ekor: t['tail'] as String? ?? ''), _ => null };
        terminal = m['terminal'] == true;
        if (m['older'] != null) adaLama = m['older']! as bool;
        siap = true;
        return Berubah.isi;
      case 'delta':
        final set = m['set'] as String?, add = m['add'] as String? ?? '';
        switch (m['k']) {
          case 'output':
            final c = buka[m['call']];
            if (c == null) return Berubah.tidak;
            c.keluaran = set ?? c.keluaran + add;
            return Berubah.hidup;
          case 'tests':
            final t = tes;
            if (t == null) return Berubah.tidak;
            tes = (perintah: t.perintah, ekor: set ?? t.ekor + add);
            return Berubah.hidup;
          case 'text':
            tulisan = set ?? tulisan + add;
            if (set != null && set.isEmpty) pikiran = '';
            return Berubah.tulisan;
          default:
            pikiran = set ?? pikiran + add;
            return Berubah.tulisan;
        }
      case 'step':
        final call = m['call']! as String;
        if (m['do'] == 'start') {
          buka[call] = LangkahBuka(m['title'] as String? ?? '', m['tool'] as String? ?? '', m['at'] as int? ?? 0, '');
        } else {
          buka.remove(call);
        }
        return Berubah.hidup;
      case 'state':
        hidup = _keadaan(m);
        if (!bekerja) {
          buka.clear();
          tulisan = pikiran = '';
          tes = null;
        }
        return Berubah.hidup;
      case 'set':
        setelan = Setelan(m['set']! as Isi);
        return Berubah.hidup;
      case 'question':
        tanya = Tanya(m);
        return Berubah.hidup;
      case 'question.closed':
        if (tanya?.q == m['q']) tanya = null;
        tertutup = m;
        return Berubah.hidup;
      case 'prompt.ack':
        // Tahapnya hanya maju; kabar yang terlambat tidak memundurkannya.
        final ref = m['ref']! as String, baru = m['stage']! as String;
        final ada = tahap[ref];
        if (ada != null && ada.tahap != 'saved' && baru == 'saved') return Berubah.tidak;
        tahap[ref] = (tahap: baru, e: m['e'] as String?);
        return Berubah.hidup;
      case 'queue':
        antrean = (m['items']! as List).cast();
        return Berubah.hidup;
      case 'agent':
        final a = Subagent(m['agent']! as Isi);
        a.hidup ? subagent[a.id] = a : subagent.remove(a.id);
        return Berubah.hidup;
      case 'job':
        final j = KerjaLatar(m['job']! as Isi);
        latar[j.id] = j;
        return Berubah.hidup;
      case 'tests':
        tes = m['state'] == 'running' ? (perintah: m['command'] as String? ?? '', ekor: '') : null;
        return Berubah.hidup;
      case 'notice':
        kabar.add((kode: m['code']! as String, teks: m['text']! as String));
        return Berubah.hidup;
      case 'suggestions':
        final list = (m['items']! as List).cast<Isi>();
        saran = [for (final x in list) (text: x['text']! as String, from: x['from']! as String)];
        return Berubah.hidup;
      default:
        return Berubah.tidak;
    }
  }

  static const _kolom = ['phase', 'step', 'steps', 'since', 'credits', 'model', 'why', 'retry', 'place', 'cut'];
  static Hidup _keadaan(Isi m) => Hidup({for (final k in _kolom) if (m[k] != null) k: m[k]});

  /// Jawaban `chat.older`: entri yang lebih lama, urut dari yang terlama.
  void tambahLama(List<Entri> lama, bool masihAda) {
    final ada = {for (final x in entri) x.e};
    entri = [...lama.where((x) => !ada.contains(x.e)), ...entri];
    adaLama = masihAda;
  }

  /// Ringkasan giliran dengan waktu yang sama: yang terakhir berlaku, di tempat yang pertama.
  List<Entri> tampak() {
    final akhir = <int, Balok>{};
    for (final x in entri) {
      for (final b in x.isi) {
        if (b.k == 'turn') akhir[Ringkasan(b.j).waktu] = b;
      }
    }
    final sudah = <int>{};
    final out = <Entri>[];
    for (final x in entri) {
      if (!x.isi.any((b) => b.k == 'turn')) {
        if (x.isi.isNotEmpty) out.add(x);
        continue;
      }
      final v = [
        for (final b in x.isi)
          if (b.k != 'turn') b.j else if (sudah.add(Ringkasan(b.j).waktu)) akhir[Ringkasan(b.j).waktu]!.j,
      ];
      if (v.isNotEmpty) out.add(Entri({...x.j, 'v': v}));
    }
    return out;
  }
}
