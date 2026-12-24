const out = process.stdout;

/** Membaca satu baris dari terminal. Yang tersembunyi tidak ditampilkan sama sekali, termasuk saat ditempel. */
export function ask(question: string, hidden: boolean): Promise<string | null> {
	return new Promise((done) => {
		const input = process.stdin;
		out.write(question);
		input.setRawMode(true);
		input.setEncoding("utf8");
		input.resume();
		let line = "";
		const finish = (value: string | null) => {
			input.off("data", onData);
			input.setRawMode(false);
			input.pause();
			out.write("\n");
			done(value);
		};
		const onData = (chunk: string) => {
			// Penanda tempel dan tombol panah bukan bagian dari isinya.
			for (const c of chunk.replace(/\x1b\[[0-9;]*[~A-Za-z]/g, "")) {
				if (c === "\r" || c === "\n") return finish(line);
				if (c === "\x03" || c === "\x04") return finish(null);
				if (c === "\x7f" || c === "\b") {
					if (line && !hidden) out.write("\b \b");
					line = line.slice(0, -1);
				} else if (c >= " ") {
					line += c;
					if (!hidden) out.write(c);
				}
			}
		};
		input.on("data", onData);
	});
}
