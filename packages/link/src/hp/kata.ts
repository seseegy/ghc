/**
 * 2.048 kata Indonesia untuk mencocokkan HP dan server. Satu kata membawa 11 bit. Urutannya bagian dari protokol: app dan
 * layanan harus memakai daftar yang sama persis, jadi daftar ini tidak pernah diubah tanpa mengganti cara menghitungnya.
 */

export const KATA_PAIRING: readonly string[] = `
abad abadi acara adat adik agen agung ahli air ajaib akar akhir akrab aksara aksi aktif aktor akur alam alamat album
alir alis alun amal aman ambil amplop anak andal aneka angin angkat angkut angsa anjak anjur antena anyam apel api
apung arah arang arena arsip arti artis arus asap asing asli asrama asri asuh atap atlas atur aula awan awas awet
ayah ayun babak baca badai badut bagan bagi bagus bahasa bahtera bahu baik baja bakar bakmi bakso balai balap balet
balik balon balsam bambu ban bandar bangau bangku bangsa bangun banjir bank bantal bantu banyak bapak barat baris
barter basah basket basuh batas batin batuk bau bawal bawang bayam bayar bayi beasiswa beban bebas bebek becak bedah
bedak bekal beku belajar belakang belalai belang belanja beli beliung belut benar benda bendera benih bening benteng
bentuk benua berani berita berkas berkat bersih besar besi besok betah betis betul biasa biaya bibir bibit bicara
bidan bidang bijak biji bikin bilah bimbing bina binatang bingkai bintang biola biru bisa bisik biskuit bisnis bisu
blok bobot bocah bocor bohlam bola bolu boneka bonsai bonus bosan botak botol brosur buai buaya bubuk budaya budi
bugar buih bukit bukti buku bulan bulat bule bumbu bumi bundar bunga bungkus bunyi buram buruh burung busana busur
buta butik butir butuh buyut cabai cabang cadar cahaya cair cakap cakram calon camat camilan campur canda canggih
cangkir cangkul cantik cantol cap capai capung cara cat catat catur cawan celah celana cemara cemas cendol cengkih
cepat cerah cerdas cerdik cerita cermat cermin ceroboh cetak cicak cicil cilok cincin cipta ciri cita coba cocok
colek contoh copot corak coret corong cuaca cucu cuka cukup cukur cuma cumi cuti daerah daftar daging dahan dahi
dahulu dalam dalang damai dana danau dandan dapat dapur darat dasar dasi datang daun daur daya dayung debat debu
dekat delapan delima delman demam demo denah dengan dengar dentum depan depot derajat deras desa desain detik dewan
dewasa dialog diam digit dinas dinding dingin diri diskon divan doa dokar dokter dolar domba dompet dongeng dorong
dosen drama dua duduk duit dukung dulu dunia duri durian dusun duta edar edisi efek ekonomi ekor elang elok emas
ember embun empang empat empuk enak enam encer energi engsel entah epik erat etika fajar fakta famili fasih favorit
film filter final firasat fisik fokus folder fondasi formal formulir forum fosil foto fungsi gabung gabus gadai
gading gadis gagak gagang gajah gaji galah galau galeri galon gambar gambir gambut gamelan gampang gandum gang
ganjil ganti gantung garam garansi garasi garpu garuda gasing gatal gaun gawang gaya gazebo gebyar gedung gelang
gelap geledek geli gemar gembira gembok gembul gemetar gemuk gemuruh genap gendang gendong genggam gengsi genta
genteng geometri gerak gerbang gerbong gergaji gerhana gerimis gerobak gesit getah getuk giat gigi gigit giling
gilir ginjal gitar gizi golok gong goreng gores gosok gotong goyang grafik gratis grup gubuk guci gudang gudeg gugur
gula gulai guling gunting guntur gunung gurau gurih guru gurun habis hadap hadiah hadir hafal hak halaman halte
halus hamba hampir handuk hangat hantar hapus harap harga hari harimau harta harum hasil hati hawa hebat hektar
helai helm hemat hening hewan hias hiasan hibur hidung hidup hijau hikmah hilang hilir himpun hingga hirup hitam
hitung hobi hormat hotel hubung hujan hulu huni huruf hutan ibu ijazah ikal ikan ikat iklan iklim ilmu impor indah
induk industri ingat ingin insang intan inti irama iris isi istana istri isyarat jabat jadi jadwal jago jagung jahe
jahit jajan jala jalin jalur jam jambu jamin jamur jangkar jangkrik janji jantan jantung jarak jarang jaring jarum
jasa jati jauh jawab jawara jelas jelita jembatan jemput jemur jenaka jendela jenis jenius jernih jeruji jeruk jilat
jilid jimat jinak jingga jins jiwa jodoh joget joran jual juara judul jujur jumbo jumlah jumpa juri jurnal juru
jurus juta kabar kabel kabin kabut kaca kacang kacau kadal kadang kado kagum kail kaisar kait kaji kakak kakek kaki
kaku kalbu kaldu kalem kaleng kalimat kalung kamar kambing kamera kampung kampus kamus kanan kancil kancing kandung
kangen kangkung kantin kantong kantor kantuk kapal kapten kapur karcis karet karib karir karton kartu karya kasih
kasur katak katun kaum kawah kawat kawin kayuh kebun kecap kecil kejar keju kelabu kelapa kelas keliling kelinci
kelir kelopak keluar keluarga kemah kemarin kembali kembang kembar kemeja kemudi kenal kenari kencang kendali kendi
kenyal kenyang kepak kepala kepiting kepul kera keramik kerang kerbau kereta kering keris keriting kerja kernet
kertas kerucut kerupuk kesan ketan ketel ketik ketua ketupat khas khusus kicau kidal kijang kilap kilau kilo kincir
kios kipas kiri kirim kisah klakson klasik klinik koala kobar kode kodok kokoh kolak kolam kolang koleksi kolom
kolong komandan komedi komet komik kompas kompor komputer kondang konser kontak kontan kopi korek korma kostum kota
koyak kran kreasi kredit krim kristal kuah kuali kualitas kuat kubis kubu kucing kuda kudus kuil kukuh kukus kulkas
kultur kumbang kumis kumpul kunci kuncup kuning kunjung kuno kupas kuping kupu kurang kurir kursi kursus kurva kutip
kutub laba label labu lacak laci lada ladang lahan lahap lahir laju laki laksa lalat lambai lambang lambat lampau
lampu lancar lancip landak landas langit langkah langsung lanjut lantai lantang lapang lapar lapis lapor larik larut
laser latar latih laut lautan lawas layak layu lebah lebih lebur lega lekas lelucon lemak lemari lembab lembing
lembu lembut lempar lempeng lempuk lengan lengkap lengkuas lensa lentera lentik lentur lepas lereng lesung lewat
liar libur lidah lidi lift lihat lilin lima limau limbah lincah lingkar lintang lintas lipat liput lirik lisan
listrik lobak loceng logam logat logika lokal lokasi loker lomba lompat loncat lonceng longgar lonjong lontar
lontong lorong los loyal luar lugas lugu luhur lukis lulur lumba lumbung lumer lumpia lumut lunak lunas luncur lupa
lurah lurus lusa lusin lusuh lutut luwes maaf macam macan macet madu magang magma magnet mahal mahir mahkota main
maju makalah makmur makna maluku mama mampir mampu mandi mandiri mandor mangga manggis mangkuk manis manja manusia
manyar mapan marga mari markas marmer martabak martil masak masalah massa masuk masyhur mata matang mawar mayor
medali media megah meja mekar melati melek melodi menara mendung menit mentah mental mentari mentega menteri menu
merak merdeka merdu merek meriah meriam merica merpati mesin mesjid mesra mestika meter metode mewah milik mimbar
mimpi minat minggu minta minum minyak miring mirip misal misi mobil mode model modern modul mohon molek momen monas
monitor montir moral motif motor muara muat muda mudah mudik mujur muka mulas mulia mulut muncul mungil mungkin
murai murid murni musang museum musik musim musuh mutiara mutlak mutu nadi naga naik nakhoda nalar nama nampan nanas
nangka nanti narasi nasib nasional naskah natal naung negara negeri nelayan nenek neraca neraka netral ngarai niaga
niat nikmat nila nilai nilam nobar nomor nota novel nuansa nuri nusa nutrisi nyala nyali nyaman nyamuk nyanyi
nyaring nyaris nyata nyenyak nyiur nyonya obat objek obor obral obrol odong ojek olah oleh ombak omong onde ongkos
onta opini optik orang orbit organ ortu otak otomatis otot oval pabrik pacu padam padi paduan pagar pagi pahat
pahlawan pajang pakai pakan pakis paksa paku palem paling palu pamer pamit panas panci pancing pandai pandang pandu
panen pangan panggil panggung pangkal pangkas panitia panjat pantau pantul pantun papan papaya parabola paragraf
paras parfum parit parkir pasang pasien pasir paspor pasta pasti pasukan patuh patung patut paus pawai paya payah
payung pecah pecel peci pedagang pedal pedas pedati peduli pegang pegawai pejal pekerja pelajar pelan pelangi pelaut
pelihara pelikan pelita pelopor peluang peluit peluk pemuda pena pencak pendek pendopo pensil pentas penting penuh
penyu perahu peran perangko percaya percik perdana pergi perigi perisai perkasa perkutut perlu permai permata permen
pernah persik pertama pesat pesawat peserta pesisir pesona pesta petak petani peti petis petua piala piawai pigura
pijar pijat pikir piknik pilar pilih pilot pindah pinggang pinggir pinjam pintar pintu pion pipa pipi pipit piring
pisang pisau pita plafon planet plastik plester pohon pojok pokok pola polisi polos pompa pondok popok populer porsi
portal pos posisi potong potret prakarya praktik pramuka prasasti presiden prestasi pribadi prima profil program
proses proyek puas puasa pucuk pudar puding puisi pujangga puji pukat pukul pulang pulau pulih pulsa pulut puncak
punggung pungut punya pupuk pura purba purnama pusaka pusat pustaka putar putih putik putri puyuh raba racik radar
radio ragam ragu rahang rahasia raih raja rajawali rajin rajut raket rakit rakus rakyat ramai rambat rambutan rampai
rampung ramu ranah rancang rangka rangkai rangkul ranjang ransel rantai rantau ranting rapat rapi rapor ras rasi
ratus raut rawat rawon rayap rayu rebana rebung rebus reda redup rekam rekan rekor rekreasi rela remaja rembang
rembulan rempah rencana rendah rendam renggang rengkuh rentang renung renyah resep resik resmi restu rezeki riang
ribu rimba rimbun rinci rindang rindu ringan ringkas ringkik rintik rintis risalah risol ritme riwayat robot roda
rohani roket roman rombong rompi ronda rotan roti royal ruang ruas rubah rugi rujak rukun rumah rumbai rumit rumpun
rumput rumus runcing runding rupa rupiah rusuk rute rutin sabda sabit sablon sabuk sabun sagu sahabat saham sahur
saing sajak saji saksi sakti salad salak saldo saleh salin salju salur saluran samar sambil sambung sambut sampah
sampai samping sampul samudra sandal sandar sandi sanding sanggar sanggul sanggup sangkar santap santun sapa sapu
saraf saran sarana sarapan sarung sasana sasar sastra satai satu satwa saudara saung sawah sawi sawit sawo sayang
sayap sayur sebar seberang sebut sedap sedekah sedia sedih sedikit sedot segar segel segera segi sehat seimbang
sejarah sejati sejuk sekarang sekat sekoci sekolah sekop sekrup sela selada selam selamat selasar selatan selesai
selimut selip selokan seluncur semai semangat semangka sembilan sembuh semen semester semi sempat sempit sempurna
semut senam senang sendi sendiri sendok sengat senin senja senjata senter sentosa sentuh senyap senyawa senyum sepak
sepatu sepeda sepi sepuh sepuluh serabut seragam serai serambi serangga serasi serba serbet serbuk serdadu serigala
sering serius seru seruling sesuai setahun setang setara setia setir setor setrika setuju sewa siaga siamang siap
siar sidik sifat sigap sihir sikap siku silang silat simak simbal simbol simpan simpang simpul sinar singa singgah
singkat singkong sinyal siput siram sirih sirkuit sirkus sirop sirsak sisip sisir siswa situs skala skema skor
skripsi soal sobat soda sofa soja soket solar solusi sopan sorak sore sorot sosis sosok soto spanduk spasi spiral
spons stabil stadion stasiun stiker stok strategi studi studio suami suara suasana subuh subur suci sudi sudut
sugesti suhu suka sulam sulap suling sultan suluh sulung sumber sumbu sumpit sumur sungai sungguh sunting sunyi
super surat surga surya susu susul susun sutra swasta syair syukur taat tabah tabel tabib tabir tabung tabur tagar
tagih tahap tahta tahu tahun tajuk takjub taksi taktik talang talas tali tamasya tambak tambal tambang tampan tampil
tamu tanah tanam tancap tandan tandu tangan tangga tangguh tanggul tangkap tangkas tani tanjung tantang tanya tapak
tape tapis target tarif tarik taring taruh tatap tauge taut tawa tawar tawon tebak tebal tebar tebing tebu teduh
tegak tegas teguh tegur tekad teknik teko teks tekun teladan telaga telapak telepon telinga teliti telop teluk telur
tema teman tembaga tembakau tembok tembus tempa tempe tempel tempo tempuh temu tenaga tenang tenda tengah tenggara
tengok tenis tentara tenun teori tepat tepi tepuk tepung terampil terap teras teratai terbang terbit teri terima
terjal terjun terka ternak terompet teropong terowong terpal tertib terung tetangga tetap tetes tiang tiba tidur
tiga tikar tiket tikus timah timba timbang timbul timun timur tindak tinggal tinggi tingkat tinta tipe tipis tirai
tiram tiris tirta tiru titah titik titip tiup toga toko tokoh toleh tolong tomat tombol tong tongkat tonjol tonton
topan topeng topi topik total tradisi tripleks tropis truk tuah tuan tubuh tudung tugas tugu tuju tujuh tukang tukar
tulis tulus tumbuh tumit tumpah tumpang tumpeng tumpuk tunai tunang tunda tunduk tunggal tunggu tungku tuntas tuntun
tupai turis turun turut tutor tutup tutur uang ubah ubin ucap uci udang udara ufuk uji ujung ukir ukuran ulama ulas
ulek ulung umat umbi umum umur undang undi undur unggas unggul unggun ungkap ungkit ungu unik unit unjuk untai
untung upacara upah upik urai urut usaha usai usap usia usul usung utama utara utas utuh utus uyuh versi vila visi
vitamin vokal voli vulkanik waduk wajah wajan wajar wajib wajik wakil waktu walet wali wangi waras waris warisan
warkop warna warta warung wasiat wasit watak wawasan wayang wedang wibawa wijaya wilayah wisata wisma wisuda wortel
wujud wushu yakin yayasan yodium yoga yogurt yoyo zaitun zaman zamrud zebra zona
`.trim().split(/\s+/);
