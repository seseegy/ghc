/// Isi contoh yang sama dengan gambar rancangan.
library;

import 'package:griphub_code/protokol/pesan.dart';

import 'panggung_layar.dart';

const chatA = '0199a2b4-7c1e-7d20-9f00-000000000001', chatB = '0199a2b4-7c1e-7d20-9f00-000000000002';

Isi baris(String chat, String judul, String folder, String keadaan, String baris, int waktu, {String? cabang, int? sejak, bool baru = false}) =>
    {'chat': chat, 'title': judul, 'folder': '/home/kamu/$folder', 'state': keadaan, 'line': baris, 'at': waktu, 'branch': ?cabang, 'since': ?sejak, if (baru) 'unread': true};

final beranda = <Isi>[
  {
    't': 'chats',
    'more': false,
    'rows': [
      baris(chatB, 'Rapikan retur pesanan', 'toko-kopi', 'waiting', 'docker compose up -d', jam(21, 3), cabang: 'fitur/retur'),
      baris(chatA, 'Tambah ekspor CSV', 'pakar', 'running', 'Menjalankan npm test', jam(21, 3), cabang: 'fitur/ekspor', sejak: jam(21, 2)),
      baris('c3', 'Cari sumber lambatnya login', 'pakar', 'running', 'Berpikir', jam(21, 2), sejak: jam(21, 3, 19)),
      baris('c4', 'Perbaiki tampilan struk', 'toko-kopi', 'done', '3 berkas, tes lulus', jam(19, 40)),
      baris('c5', 'Naikkan versi Prisma', 'pakar', 'cut', '', jam(17, 12)),
    ],
  },
  {'t': 'account', 'balance': 5.1, 'today': 0.9, 'daily': 2},
];

const setelan = {'model': 'auto', 'thinking': 'medium', 'mode': 'ask_risky', 'context': 0.4};

class Naskah {
  Naskah(this.chat);
  final String chat;
  final pesan = <Isi>[];
  String? _atas;
  int _n = 0;

  void entri(List<Isi> v, {int? waktu}) {
    final e = 'e${(++_n).toString().padLeft(7, '0')}';
    pesan.add({'t': 'entry', 'chat': chat, 'e': e, 'up': _atas, 'at': waktu ?? jam(21, 2), 'v': v});
    _atas = e;
  }

  void user(String s) => entri([{'k': 'user', 'text': s}]);
  void teks(String s) => entri([{'k': 'text', 'md': s}]);
  void langkah(String call, String judul, String alat, {String? samping, List<int>? beda, bool ok = true, String? keadaan}) {
    entri([{'k': 'call', 'call': call, 'title': judul, 'tool': alat}]);
    entri([{'k': 'result', 'call': call, 'ok': ok, 'side': ?samping, 'diff': ?beda, 'state': ?keadaan}]);
  }

  void usai({int ms = 120000, double kredit = .08, String model = 'deepseek-v4.1-flash', bool henti = false, Isi? tulis, Isi lain = const {}}) => entri([
        {'k': 'turn', 'ms': ms, 'at': jam(21, 3) + _n, 'models': [model], 'auto': true, 'requests': 4, 'tokens': 9000, 'written': ?tulis, 'credits': kredit, 'agents': 0, 'settled': true, 'aborted': henti, 'changed': true, ...lain}
      ], waktu: jam(21, 3));

  void hidup({String fase = 'idle', List<Isi> buka = const [], String teks = '', Isi? tanya, List<Isi> antre = const [], List<Isi> latar = const [], List<Isi> agent = const [], Isi lain = const {}, Isi set = setelan, bool terminal = false}) => pesan.add({
        't': 'snapshot', 'chat': chat, 'tip': _atas, 'set': set, 'older': false, if (terminal) 'terminal': true,
        'live': {'phase': fase, 'open': buka, 'text': teks, 'question': tanya, 'queue': antre, 'jobs': latar, 'agents': agent, ...lain},
      });
}

/// Layar 2: agent sedang bekerja.
Naskah bekerja() => Naskah(chatA)
  ..user('Tambahkan tombol ekspor CSV di laporan, pakai titik koma.')
  ..langkah('c1', 'Membaca laporan.ts', 'read')
  ..langkah('c2', 'Membaca csv.ts', 'read')
  ..langkah('c3', 'Membaca tabel.ts', 'read')
  ..langkah('c4', 'Membaca util.ts', 'read')
  ..langkah('c5', 'Mengubah laporan.ts', 'edit', samping: '+24 -6', beda: [24, 6])
  ..langkah('c6', 'Mengubah csv.test.ts', 'edit', samping: '+31', beda: [31, 0])
  ..teks('Tombolnya sudah ada di pojok kanan tabel. Pemisahnya titik koma.')
  ..langkah('c7', 'Cari tabel lain yang serupa', 'subagent', samping: '8 dtk')
  ..hidup(
    fase: 'tools',
    buka: [{'call': 'c8', 'title': 'Menjalankan npm test', 'tool': 'bash', 'at': jam(21, 3, 48), 'out': 'lulus pemisah titik koma\nlulus angka memakai koma\njalan 1.200 baris'}],
    lain: {'step': [3, 4], 'steps': [{'text': 'Tambah tombol', 'state': 'done'}, {'text': 'Menjalankan tes', 'state': 'active'}], 'since': jam(21, 1, 46), 'credits': 0.06},
  );

/// Layar 3: minta izin yang harus ditahan.
Isi izinTahan = {
  'q': 'q1', 'kind': 'permission', 'at': jam(21, 3),
  'card': {
    'title': 'Jalankan perintah ini?', 'tone': 'warn',
    'body': [{'code': 'docker compose up -d'}, {'dim': 'di ~/toko-kopi'}],
    'facts': [['Dampak', 'mengubah infrastruktur atau container'], ['Alasan', 'dari agent: “Tes retur butuh layanan antrean.”'], ['Undo', 'tidak bisa mengembalikan yang ini', 'warn']],
    'options': [{'id': 'once', 'label': 'Izinkan sekali', 'main': true, 'hold': true}, {'id': 'deny', 'label': 'Tolak dan beri arahan', 'note': {'title': 'Apa yang sebaiknya dilakukan?', 'hint': 'Misalnya: pakai pnpm'}}, {'id': 'stop', 'label': 'Hentikan', 'stop': true}],
  },
};
Naskah izin([Isi? q]) => Naskah(chatB)
  ..user('Retur sebagian masih salah hitung. Betulkan dan tambah tesnya.')
  ..langkah('c1', 'Membaca a.ts', 'read')
  ..langkah('c2', 'Membaca b.ts', 'read')
  ..langkah('c3', 'Mengubah compose.yml', 'edit', samping: '+9 -2', beda: [9, 2])
  ..teks('Tes retur butuh layanan antrean. Saya nyalakan dulu.')
  ..hidup(fase: 'tools', tanya: q ?? izinTahan);

/// Layar 10: selesai.
Naskah selesai({bool gagal = false}) {
  final n = Naskah(chatA)
    ..user('Tambahkan tombol ekspor CSV di laporan. Pakai titik koma, dibuka di Excel.')
    ..langkah('c1', 'Membaca laporan.ts', 'read')
    ..langkah('c2', 'Membaca csv.ts', 'read')
    ..langkah('c3', 'Mengubah src/laporan.ts', 'edit', samping: '+24 -6', beda: [24, 6])
    ..langkah('c4', 'Menulis src/csv.ts', 'write', samping: '+18', beda: [18, 0])
    ..langkah('c5', 'Menulis test/csv.test.ts', 'write', samping: '+31', beda: [31, 0])
    ..langkah('c6', 'Menjalankan npm test', 'bash', samping: '4,2 dtk')
    ..entri([{'k': 'tests', 'status': gagal ? 'failed' : 'passed', 'clean': !gagal, 'line': gagal ? '2 dari 14 tes gagal' : 'Tes lulus, 14 dari 14', 'notes': gagal ? ['Tesnya ikut berubah: 1 dihapus.'] : <String>[], 'failed': gagal ? ['migrasi › kolom nullable', 'migrasi › indeks unik'] : <String>[]}])
    ..teks('Tombol ekspor sudah ada di pojok kanan tabel. Pemisahnya titik koma dan angkanya memakai koma, jadi langsung terbaca di Excel.')
    ..usai(tulis: {'tokens': 1580, 'ms': 1000});
  return n..hidup();
}

Isi tanya(String jenis, String judul, {String? nada = 'warn', List<Isi> isi = const [], List<List<String>>? fakta, required List<Isi> pilihan}) =>
    {'q': 'q_$jenis', 'kind': jenis, 'at': jam(21, 3), 'card': {'title': judul, 'tone': ?nada, 'body': isi, 'facts': ?fakta, 'options': pilihan}};
Isi pilih(String id, String label, {bool utama = false, bool tahan = false, bool henti = false, bool sidik = false, String? rincian, Isi? catatan}) =>
    {'id': id, 'label': label, if (utama) 'main': true, if (tahan) 'hold': true, if (henti) 'stop': true, if (sidik) 'unlock': true, 'detail': ?rincian, 'note': ?catatan};

final _tolak = pilih('deny', 'Tolak dan beri arahan', catatan: {'title': 'Apa yang sebaiknya dilakukan?', 'hint': 'Misalnya: pakai pnpm'});
final _henti = pilih('stop', 'Hentikan', henti: true);

/// Pertanyaan agent, dengan bentuk yang dibuat `ask` di `kartu.ts`.
Isi tanyaAgent(List<Isi> soal) {
  final satu = soal.length == 1 && soal.single['multiple'] != true;
  final o = (soal.first['options']! as List).cast<Isi>();
  return {
    ...tanya('ask', 'Agent bertanya', isi: [for (final (i, s) in soal.indexed) {'text': '${soal.length > 1 ? '${i + 1}. ' : ''}${s['question']}'}], pilihan: [
      if (satu) for (final (i, x) in o.indexed) pilih('o$i', x['label']! as String, rincian: x['detail'] as String?),
      satu ? pilih('own', 'Tulis sendiri…', catatan: {'title': soal.single['question'], 'needed': true}) : pilih('send', 'Kirim jawaban', utama: true, catatan: {'title': 'Kirim jawaban', 'needed': true}),
      pilih('skip', 'Jangan jawab'),
    ]),
  }..update('card', (c) => {...c! as Isi, 'ask': soal});
}

final soalKunci = <String, Object?>{'question': 'Backup kunci API ikut atau tidak?', 'header': 'Kunci', 'options': [{'label': 'Tidak pernah', 'detail': 'Paling aman; kunci dimasukkan ulang setelah pulih', 'recommended': true}, {'label': 'Ikut, terenkripsi', 'detail': 'Perlu passphrase saat pulih'}]};
final soalBeberapa = <Isi>[
  soalKunci,
  {'question': 'Yang ikut dicadangkan apa saja?', 'header': 'Isi', 'multiple': true, 'options': [{'label': 'Chat', 'detail': 'Semua riwayat di server ini'}, {'label': 'Ingatan', 'detail': 'Umum dan per proyek'}, {'label': 'Setelan', 'detail': 'Tanpa kunci'}]},
  {'question': 'Simpan di mana?', 'options': [{'label': 'Berkas', 'detail': 'Di folder rumah'}, {'label': 'GitHub', 'detail': 'Repo privat milikmu'}]},
];

/// Tiga belas pertanyaan, dengan bentuk yang dibuat `kartu.ts`.
final pertanyaan = <String, Isi>{
  'p01-perintah': tanya('permission', 'Jalankan perintah ini?', isi: [{'code': 'npm run format'}, {'dim': 'di ~/pakar'}], fakta: [['Dampak', 'menjalankan kode milik proyek'], ['Alasan', 'dari agent: “Rapikan format sebelum tes.”']], pilihan: [pilih('once', 'Izinkan sekali', utama: true), pilih('always', 'Selalu untuk npm run format di proyek ini'), _tolak, _henti]),
  'p02-berkas': tanya('permission', 'Ubah berkas ini?', isi: [{'path': 'src/laporan.ts'}, {'del': 'return r.total'}, {'add': 'return angka(r.total)'}], fakta: [['Dampak', 'mengubah berkas']], pilihan: [pilih('once', 'Izinkan sekali', utama: true), _tolak, _henti]),
  'p04-kredit': tanya('budget', 'Batas harian hampir tercapai', isi: [{'text': 'Terpakai ~1,8 dari 2 kredit. Saldo 5,1.'}], pilihan: [pilih('raise', 'Tambah 2 kredit', rincian: 'batas menjadi 4', utama: true, sidik: true), pilih('continue', 'Lanjut sampai batasnya'), pilih('cheaper', 'Lanjut dengan model lebih murah (gpt-5.6-luna)'), pilih('stop', 'Berhenti di sini', henti: true)]),
  'p05-berputar': tanya('loop', 'Agent berputar-putar', isi: [{'text': 'Perintah yang sama dijalankan 5 kali tanpa hasil baru. Mau diarahkan?'}, {'code': 'npm run build'}], pilihan: [pilih('direct', 'Beri arahan', utama: true, catatan: {'title': 'Arahkan ke mana?', 'needed': true}), pilih('continue', 'Biarkan lanjut'), _henti]),
  'p06-mahal': tanya('brake', 'Giliran ini lebih mahal dari biasanya', isi: [{'text': 'Sudah 0,42 kredit, sedangkan rata-rata di chat ini 0,07 kredit per giliran.'}], pilihan: [pilih('continue', 'Lanjutkan', utama: true), pilih('stop', 'Berhenti di sini', henti: true)]),
  'p07-situs': tanya('site', 'Buka papaparse.com?', nada: null, isi: [{'code': 'https://www.papaparse.com/docs'}, {'text': 'Situs ini belum pernah disebut di chat ini. Alamat lengkap di atas akan terkirim ke sana.'}], pilihan: [pilih('allow', 'Izinkan situs ini di chat ini', utama: true), pilih('deny', 'Jangan buka'), _henti]),
  'p08-mcp': tanya('mcp', 'Pakai create_issue dari github?', isi: [{'dim': 'title'}, {'code': 'Retur sebagian salah hitung'}, {'dim': 'repo'}, {'code': 'toko-kopi'}, {'dim': 'Kata servernya: Membuat issue baru di repo.'}], pilihan: [pilih('once', 'Izinkan sekali', utama: true), pilih('always', 'Selalu untuk tool ini di proyek ini'), pilih('deny', 'Tolak'), _henti]),
  'p09-rahasia': tanya('secret', 'Ada yang tampak seperti kunci rahasia', isi: [{'text': '.env.contoh memuat kunci API. Isinya akan terkirim ke model lewat router.'}], pilihan: [pilih('mask', 'Samarkan', rincian: 'sisanya tetap dikirim', utama: true), pilih('send', 'Kirim apa adanya')]),
  'p10-gambar': tanya('vision', 'deepseek-v4.1-flash tidak bisa melihat gambar', nada: null, isi: [{'text': 'gpt-5.6-luna bisa membacakan gambarnya menjadi teks, sekitar 0,01 kredit. Berlaku untuk gambar berikutnya di chat ini.'}], pilihan: [pilih('yes', 'Ya, bacakan', utama: true), pilih('no', 'Tidak')]),
  'p11-ingatan': tanya('remember', 'Ingat ini untuk chat berikutnya?', nada: null, isi: [{'text': 'Proyek ini memakai pnpm, bukan npm.'}, {'dim': 'Hanya untuk proyek ini.'}], pilihan: [pilih('save', 'Simpan', utama: true), pilih('edit', 'Ubah', catatan: {'title': 'Ubah', 'text': 'Proyek ini memakai pnpm, bukan npm.', 'needed': true}), pilih('no', 'Jangan')]),
  'p12-tes': tanya('tests', 'Jalankan tes setelah agent mengubah kode?', nada: null, isi: [{'code': 'npm test'}, {'dim': 'vitest run'}, {'text': 'Perintah ini dari package.json. Bila tesnya gagal, agent mencoba memperbaikinya.'}], pilihan: [pilih('always', 'Ya, selalu di folder ini', utama: true), pilih('once', 'Sekali ini saja'), pilih('never', 'Jangan di folder ini')]),
  'p13-percaya': tanya('trust', 'Percaya folder ini?', isi: [{'dim': '~/pakar'}, {'text': 'Folder ini membawa setelan, skill, atau server MCP yang ikut mengarahkan agent. Percayai hanya bila kamu tahu asalnya.'}, {'path': '.mcp.json'}, {'dim': 'server MCP, program yang ikut dijalankan'}, {'path': '.griphub-code/settings.json'}, {'dim': 'setelan proyek'}], pilihan: [pilih('no', 'Jangan dipakai'), pilih('yes', 'Percaya')]),
  '128-usul-otomasi': tanya('automation', 'Agent mengusulkan otomasi', isi: [{'text': 'Tes toko-kopi'}, {'text': 'Cari sebab tes gagal dan perbaiki. Jangan ubah tesnya.'}, {'dim': 'Jalan sendiri tanpa ditanya, paling lama 1 jam:'}, {'code': 'npm test'}], fakta: [['Kapan', 'Tiap 30 menit dari 08.00 sampai 22.00 (29 kali sehari)'], ['Hanya bila', 'perintah ini gagal'], ['Dikerjakan', 'Oleh Penjaga tes'], ['Batas', '10 kredit sekali jalan, paling banyak 30 kredit atau Rp 9.000 sehari', 'warn'], ['Izin', 'Seperti biasa. Yang butuh izin dilewati, lalu dilaporkan']], pilihan: [pilih('yes', 'Nyalakan', utama: true), pilih('edit', 'Ubah', catatan: {'title': 'Apa yang diubah?', 'hint': 'misalnya: jam 7 pagi saja, batas 5 kredit', 'needed': true}), pilih('no', 'Jangan')]),
  '20-rencana': tanya('plan', 'Jalankan rencana ini?', nada: null, isi: [{'md': '1. Tambah koneksi baru di `db.ts`, yang lama tetap jalan.\n2. Buat migrasi untuk 6 tabel.\n3. Salin data, lalu bandingkan jumlah barisnya.\n4. Ganti koneksi dan jalankan semua tes.'}], pilihan: [pilih('run', 'Setujui dan jalankan', rincian: 'mode Yang berisiko', utama: true), pilih('change', 'Ubah rencananya', catatan: {'title': 'Ubah rencananya', 'needed': true}), pilih('exit', 'Keluar dari mode rencana')]),
  '21-saldo': tanya('empty', 'Saldo habis', nada: 'bad', isi: [{'text': 'Pekerjaanmu tersimpan di chat ini. Kirim pesan lagi untuk melanjutkan setelah saldo terisi.'}], pilihan: [pilih('cheaper', 'Lanjut dengan gpt-5.6-luna'), pilih('stop', 'Berhenti', henti: true)]),
};

/// Jawaban `models`, sama bentuknya dengan server.
Isi modelUji() {
  Isi m(String id, num? kredit, String konteks, {bool gambar = true, String sehat = 'bekerja', bool mati = false, String? minimum = '0,01', List<String> ukur = const ['99,2% berhasil', 'mulai menjawab 1,2 dtk', '84 token/dtk'], String jawaban = '128k', int? tunggu, int? dipakai}) => {
        'wait': tunggu, 'used': dipakai,
        'id': id, 'credits': kredit, 'price': kredit == null ? 'tarif belum diketahui' : '${'$kredit'.replaceAll('.', ',')}/1jt · min ${minimum ?? '?'}', 'health': sehat, 'down': mati,
        'thinking': ['off', 'low', 'medium', 'high'], 'vision': gambar,
        'facts': {'vision': gambar ? 'bisa' : 'tidak', 'thinking': 'Rendah sampai Tinggi', 'tools': 'bisa', 'pdf': 'tidak', 'search': 'belum diketahui', 'context': konteks, 'output': jawaban, 'measured': ukur},
      };
  return {
    'auto': {'id': 'auto', 'name': 'Pintar', 'about': 'Memilih yang termurah yang sanggup'}, 'chosen': 'auto', 'thinking': 'medium', 'mode': 'ask_risky',
    'models': [
      m('gpt-5.6-luna', .01, '400k', tunggu: 7100, dipakai: 40),
      m('deepseek-v4.1-flash', .03, '1,05jt', gambar: false),
      m('gpt-6.1-terra', .09, '400k', sehat: 'lambat', ukur: const ['91% berhasil', 'mulai menjawab 6,4 dtk']),
      m('claude-sonnet-5', .12, '200k', minimum: '0,05', tunggu: 5200, dipakai: 900),
      m('gpt-6.1-sol', .15, '1jt'),
      m('gpt-6.3-astra', .11, '400k', sehat: 'mati', mati: true, ukur: const []),
    ],
  };
}

Isi kreditUji() => {
      'balance': 5.1, 'today': 0.9, 'daily': 2, 'login': true, 'tier': 'Perak',
      'batches': [{'left': 3.6, 'expires': null}, {'left': 1.5, 'expires': '2026-12-24T17:00:00.000Z'}],
    };

Isi rencanaUndo() => {
      'plan': 'u_1',
      'items': [
        {'path': 'src/laporan.ts', 'action': 'restore', 'touched': false},
        {'path': 'src/csv.ts', 'action': 'delete', 'touched': true},
        {'path': 'test/lama.test.ts', 'action': 'recreate', 'touched': false},
      ],
      'skipped': ['data/besar.sqlite'],
    };

Isi rencanaGit() => {
      'branch': 'fitur/ekspor', 'prefix': '',
      'files': [
        {'path': 'src/laporan.ts', 'kind': 'changed', 'staged': false, 'partial': false, 'secret': false, 'chosen': true},
        {'path': 'src/csv.ts', 'kind': 'new', 'staged': false, 'partial': false, 'secret': false, 'chosen': true},
        {'path': 'README.md', 'kind': 'changed', 'staged': false, 'partial': false, 'secret': false, 'chosen': false},
        {'path': '.env', 'kind': 'new', 'staged': false, 'partial': false, 'secret': true, 'chosen': false},
      ],
    };
