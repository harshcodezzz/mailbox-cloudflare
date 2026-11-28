import { useEffect, useState } from "react";
import QRCode from "qrcode";

interface TotpQrCodeProps {
  uri: string;
}

export function TotpQrCode({ uri }: TotpQrCodeProps) {
  const [dataUrl, setDataUrl] = useState("");

  useEffect(() => {
    let cancelled = false;
    void QRCode.toDataURL(uri, {
      width: 176,
      margin: 1,
      color: {
        dark: "#19292b",
        light: "#ffffff",
      },
    }).then((url) => {
      if (!cancelled) setDataUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [uri]);

  if (!dataUrl) {
    return (
      <div className="mx-auto flex size-44 items-center justify-center rounded-xl border bg-white text-xs text-muted-foreground">
        Generating QR…
      </div>
    );
  }

  return (
    <div className="mx-auto w-fit rounded-xl border bg-white p-2 shadow-2xs">
      <img
        src={dataUrl}
        alt="Authenticator QR code"
        width={176}
        height={176}
        className="block rounded-lg"
      />
    </div>
  );
}
