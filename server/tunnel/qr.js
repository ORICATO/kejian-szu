import qrcode from 'qrcode-generator';
import sharp from 'sharp';

export async function makeQr(url) {
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const svg = qr.createSvgTag(10, 40);
  return sharp(Buffer.from(svg)).png().toBuffer();
}
