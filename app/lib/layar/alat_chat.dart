/// Yang ikut membentuk jawaban agent di chat ini: ingatan, skill, dan server MCP.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../bagian/halaman.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/chat.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'dok_sambungan.dart';
import 'info_chat.dart';

class LayarIngatan extends StatelessWidget {
  const LayarIngatan({super.key, required this.ruang});
  final RuangChat ruang;

  Future<Object?> _minta([Isi isi = const {}]) => ruang.server.minta('memory', {'chat': ruang.chat, ...isi});

  void _tulis(BuildContext context, Pengubah lakukan, {String? lama, String scope = 'project'}) => unawaited(bukaPilihan(context, judul: lama == null ? context.t.tambahIngatan : context.t.ubah, isi: (tutup) => [
        Text(scope == 'user' ? context.t.ingatanUmumIsi : context.t.ingatanProyekIsi, style: Huruf.kecil.w(context.w.redup)),
        jarakDok,
        KolomTersimpan(awal: lama ?? '', petunjuk: context.t.ingatanPetunjuk, batal: tutup, simpan: (x) {
          tutup();
          unawaited(lakukan(() => _minta({'do': lama == null ? 'add' : 'edit', 'scope': scope, 'text': x, 'old': ?lama})));
        }),
      ]));

  void _urus(BuildContext context, Pengubah lakukan, String scope, String teks) => unawaited(bukaPilihan(context, judul: context.t.ingatan, isi: (tutup) => [
        Text(teks, style: Huruf.isi.w(context.w.teks)),
        const SizedBox(height: 6),
        BarisMenu(ikon: Ikon.pensil, judul: context.t.ubah, onTap: () {
          tutup();
          _tulis(context, lakukan, lama: teks, scope: scope);
        }),
        BarisMenu(ikon: Ikon.hapus, warnaIkon: context.w.gagal, judul: context.t.hapus, onTap: () {
          tutup();
          unawaited(lakukan(() => _minta({'do': 'remove', 'scope': scope, 'old': teks})));
        }),
      ]));

  @override
  Widget build(BuildContext context) => HalamanServer(
        server: ruang.server,
        judul: context.t.ingatan,
        sub: ruang.judul,
        perlu: ('memory', context.t.ingatan),
        ambil: _minta,
        isi: (context, d, lakukan) {
          final t = context.t, w = context.w, fakta = (d['facts']! as List).cast<Isi>();
          return [
            if (d['on'] != true) Padding(padding: const EdgeInsets.only(top: 8), child: Text(t.ingatanMati, style: Huruf.isi.w(w.tanya))),
            for (final (scope, judul, kosong) in [('project', t.ingatanProyek, t.ingatanKosong), ('user', t.ingatanUmum, t.ingatanUmumKosong)]) ...[
              JudulBagian(judul, awal: scope == 'project'),
              if (!fakta.any((f) => f['scope'] == scope)) Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: Text(kosong, style: Huruf.isi.w(w.redup))),
              for (final f in fakta)
                if (f['scope'] == scope) BarisMenu(judul: f['text']! as String, onTap: () => _urus(context, lakukan, scope, f['text']! as String), kanan: const Padding(padding: EdgeInsets.only(left: 10), child: GambarIkon(Ikon.titikTiga, ukuran: 18))),
            ],
          ];
        },
        dok: (context, d, lakukan) => IsiDok(
          'ingatan',
          TombolBerdua(
            Tombol(context.t.untukSemua, ikon: Ikon.tambah, onTap: () => _tulis(context, lakukan, scope: 'user')),
            Tombol(context.t.untukProyek, ikon: Ikon.tambah, jenis: JenisTombol.utama, tinggi: 48, onTap: () => _tulis(context, lakukan)),
          ),
        ),
      );
}

class LayarSkill extends StatelessWidget {
  const LayarSkill({super.key, required this.ruang});
  final RuangChat ruang;
  @override
  Widget build(BuildContext context) => HalamanServer(
        server: ruang.server,
        judul: 'Skill',
        sub: ruang.judul,
        perlu: ('skills', 'Skill'),
        ambil: () => ruang.server.minta('skills', {'chat': ruang.chat}),
        isi: (context, d, _) {
          final t = context.t, w = context.w, semua = (d['skills']! as List).cast<Isi>();
          return [
            Padding(padding: const EdgeInsets.only(top: 4, bottom: 8), child: Text(semua.isEmpty ? t.skillKosong : t.skillIsi, style: Huruf.isi.w(w.redup))),
            for (final x in semua)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 10),
                child: MergeSemantics(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(x['name']! as String, style: Huruf.mono.w(w.teks)), if ((x['about']! as String).isNotEmpty) Padding(padding: const EdgeInsets.only(top: 2), child: Text(x['about']! as String, style: Huruf.kecil.w(w.redup)))])),
              ),
          ];
        },
      );
}

class LayarMcp extends StatelessWidget {
  const LayarMcp({super.key, required this.ruang});
  final RuangChat ruang;
  Future<Object?> _minta([Isi isi = const {}]) => ruang.server.minta('mcp', {'chat': ruang.chat, ...isi});

  void _urus(BuildContext context, Pengubah lakukan, Isi x) => unawaited(bukaPilihan(context, judul: x['name']! as String, isi: (tutup) {
        final t = context.t, w = context.w, alat = (x['tools']! as List).cast<Isi>();
        void apa(String y) {
          tutup();
          unawaited(lakukan(() => _minta({'name': x['name'], 'do': y})));
        }

        return [
          if (x['problem'] case final String p) Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(p, style: Huruf.kecil.w(w.gagal))),
          for (final a in alat) Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(a['name']! as String, style: Huruf.mono.copyWith(color: w.teks, fontSize: 13)), if ((a['about']! as String).isNotEmpty) Text(a['about']! as String, style: Huruf.kecil.w(w.redup))])),
          jarakDok,
          TombolBerdua(Tombol(t.matikanChat, onTap: x['state'] == 'off' ? null : () => apa('off')), Tombol(x['state'] == 'off' ? t.nyalakan : t.sambungUlang, jenis: JenisTombol.utama, tinggi: 48, onTap: () => apa('again'))),
        ];
      }));

  @override
  Widget build(BuildContext context) => HalamanServer(
        server: ruang.server,
        judul: 'MCP',
        sub: ruang.judul,
        perlu: ('mcp', 'MCP'),
        ambil: _minta,
        isi: (context, d, lakukan) {
          final t = context.t, w = context.w, semua = (d['servers']! as List).cast<Isi>();
          return [
            Padding(padding: const EdgeInsets.only(top: 4, bottom: 8), child: Text(semua.isEmpty ? t.mcpKosong : t.mcpIsi, style: Huruf.isi.w(w.redup))),
            for (final x in semua)
              BarisMenu(
                ikon: switch (x['state']) { 'ready' => Ikon.centang, 'failed' => Ikon.silang, _ => Ikon.server },
                warnaIkon: switch (x['state']) { 'ready' => w.berhasil, 'failed' => w.gagal, _ => null },
                judul: x['name']! as String,
                sub: [x['line']! as String, if (x['project'] == true) t.dariProyek].join(' · '),
                kanan: const Padding(padding: EdgeInsets.only(left: 10), child: GambarIkon(Ikon.kanan, ukuran: 18)),
                onTap: () => _urus(context, lakukan, x),
              ),
          ];
        },
      );
}
