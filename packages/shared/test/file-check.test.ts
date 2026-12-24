import { describe, expect, it } from 'vitest';
import { fileProblem } from '../src/file-check';
import { ole, rar4, rar5, sampleFile, zip } from './sample-files';

const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const OFFICE = { '[Content_Types].xml': '<Types/>' };

describe('fileProblem', () => {
  it('takes files that are what their names say', () => {
    for (const name of ['a.pdf', 'a.docx', 'a.xlsx', 'a.pptx', 'a.zip', 'a.rar', 'a.md', 'a.csv', 'a.svg', 'a.mp4', 'a.mov']) expect(fileProblem(sampleFile(name, 3000), name.slice(2)), name).toBeNull();
    expect(fileProblem(ole('WordDocument'), 'doc')).toBeNull();
    expect(fileProblem(ole('Workbook'), 'xls')).toBeNull();
    expect(fileProblem(bytes('{\\rtf1 Hello}'), 'doc')).toBeNull();
    expect(fileProblem(rar4({ 'one.jpg': 'x' }), 'rar')).toBeNull();
    // Excel saves some text files as UTF-16.
    expect(fileProblem(bytes('\xff\xfea\0,\0b\0'), 'csv')).toBeNull();
    // Folders of a site are often named after it.
    expect(fileProblem(zip({ 'example.com/': '', 'example.com/index.html': '<p>' }), 'zip')).toBeNull();
  });

  it('refuses a program under another name', () => {
    const program = bytes('MZ\x90\0\x03\0\0\0\x04');
    for (const type of ['pdf', 'docx', 'zip', 'rar', 'txt', 'csv', 'mp4', 'doc', 'ttf', 'psd', 'fig', 'mp3']) expect(fileProblem(program, type), type).toMatch(/is not a real/);
    expect(fileProblem(ole('Property'), 'doc')).toBe('is not a real DOC file'); // an installer
    expect(fileProblem(zip({ 'a.txt': '' }), 'docx')).toBe('is not a real DOCX file');
  });

  it('refuses archives with something that runs, a password or another archive', () => {
    for (const pack of [zip, rar4, rar5]) {
      const type = pack === zip ? 'zip' : 'rar';
      expect(fileProblem(pack({ 'a.jpg': 'x', 'docs/Invoice.pdf.EXE': 'x' }), type)).toBe("has Invoice.pdf.EXE inside, which can't be added");
      expect(fileProblem(pack({ 'a.js. ': 'x' }), type)).toContain('has a.js');
      expect(fileProblem(pack({ 'Tool.app/Contents/MacOS/Tool': 'x' }), type)).toContain('has Tool.app inside');
      expect(fileProblem(pack({ 'more.zip': 'x' }), type)).toContain('has an archive inside, more.zip');
      expect(fileProblem(pack({}), type)).toMatch(/is damaged|is not a real/);
    }
    expect(fileProblem(zip({ 'a.jpg': 'x' }, 1), 'zip')).toContain('has a password');
    expect(fileProblem(rar4({ 'a.jpg': 'x' }, 4), 'rar')).toContain('has a password');
    expect(fileProblem(rar5({ 'a.jpg': 'x' }, true), 'rar')).toContain('has a password');
    expect(fileProblem(zip({ 'a.jpg': 'x' }).slice(0, -5), 'zip')).toContain('is damaged');
    expect(fileProblem(rar5({ 'a.jpg': 'x' }).slice(0, 30), 'rar')).toContain('is damaged');
  });

  it('refuses macros, scripts and documents that start programs', () => {
    expect(fileProblem(zip({ ...OFFICE, 'word/vbaProject.bin': 'x' }), 'docx')).toContain('macros');
    expect(fileProblem(zip({ mimetype: 'x', 'Basic/Standard/Module1.xml': 'x' }), 'odt')).toContain('macros');
    expect(fileProblem(ole('Workbook', '_VBA_PROJECT_CUR'), 'xls')).toContain('macros');
    for (const svg of ['<svg><script>x</script></svg>', '<svg:script/>', '<svg\nonload="x">', '<a href="javascript:x">']) expect(fileProblem(bytes(svg), 'svg'), svg).toContain('script');
    expect(fileProblem(bytes('%PDF-1.4 << /S /Launch /F (a) >>'), 'pdf')).toContain('starts a program');
    expect(fileProblem(bytes('%PDF-1.4 << /S /#4caunch >>'), 'pdf')).toContain('starts a program');
    expect(fileProblem(bytes('{\\rtf1 {\\object{\\*\\objdata 01}}}'), 'rtf')).toContain('another file');
  });

  it('is quick with files made to slow it down', { timeout: 30_000 }, () => {
    const size = 10 * 1024 * 1024;
    const slow: [Uint8Array, string][] = [
      [bytes('<svg>' + '<'.repeat(size)), 'svg'],
      [bytes('<svg>' + ' on'.repeat(size / 3)), 'svg'],
      [bytes('%PDF-' + '#4c'.repeat(size / 3)), 'pdf'],
      [zip(Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`${i}${'.'.repeat(60_000)}x`, '']))), 'zip'],
    ];
    // Only the check is timed, not the making of the files.
    for (const [file, type] of slow) {
      const start = performance.now();
      fileProblem(file, type);
      const took = performance.now() - start;
      if (process.env.TIMES) console.log(type, Math.round(took));
      expect(took, type).toBeLessThan(3000);
    }
  });
});
