import qrcode from 'qrcode-generator';

/** A QR code that opens one of this site's pages, for example path="/game". */
export default function QrCode({ path }) {
  const link = window.location.origin + window.location.pathname + '#' + path;
  const code = qrcode(0, 'M');
  code.addData(link);
  code.make();
  const onThisPcOnly = ['localhost', '127.0.0.1'].includes(window.location.hostname);

  return (
    <figure className="qr">
      <img src={code.createDataURL(6, 0)} alt={link} />
      {onThisPcOnly && <figcaption>Phones cannot open localhost. Open this page with the Wi-Fi address.</figcaption>}
    </figure>
  );
}
