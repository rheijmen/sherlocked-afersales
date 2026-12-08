"use client";

import { useEffect, useRef, useState } from "react";

// Camera QR scanner for the care cards. iPads run Safari, which has no usable native
// BarcodeDetector (caniuse: disabled by default, flag broken since 17.6), so we always use the
// barcode-detector ponyfill (ZXing C++ compiled to WebAssembly). The .wasm is served by the app
// itself from /zxing/ (copied at build time, cached by the service worker), so no CDN is needed.
// Camera: getUserMedia, rear camera; needs HTTPS (or localhost) and the host's permission.

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
let detectorPromise: Promise<Detector> | null = null;

function loadDetector(): Promise<Detector> {
  detectorPromise ??= import("barcode-detector/ponyfill").then(({ BarcodeDetector, prepareZXingModule }) => {
    prepareZXingModule({
      overrides: {
        locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? `/zxing/${path}` : prefix + path),
      },
    });
    return new BarcodeDetector({ formats: ["qr_code"] }) as unknown as Detector;
  });
  return detectorPromise;
}

type Status = "starting" | "scanning" | "denied" | "unavailable" | "error";

export default function Scanner({ onCode, onClose }: { onCode: (text: string) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<Status>("starting");
  const [detail, setDetail] = useState<string>("");
  const done = useRef(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let cancelled = false;

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus("unavailable");
        setDetail(window.isSecureContext ? "" : "De camera werkt alleen via https.");
        return;
      }
      try {
        // Load the decoder and the camera in parallel.
        const [detector, s] = await Promise.all([
          loadDetector(),
          navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }),
        ]);
        stream = s;
        if (cancelled) return;
        const video = videoRef.current!;
        video.srcObject = s;
        await video.play();
        setStatus("scanning");
        const tick = async () => {
          if (cancelled || done.current) return;
          try {
            if (video.readyState >= 2) {
              const codes = await detector.detect(video);
              if (codes.length && !done.current) {
                done.current = true;
                navigator.vibrate?.(60);
                onCode(codes[0].rawValue);
                return;
              }
            }
          } catch {
            /* a frame that fails to decode: keep going */
          }
          timer = window.setTimeout(tick, 150);
        };
        tick();
      } catch (e) {
        const name = e instanceof Error ? e.name : "";
        if (name === "NotAllowedError" || name === "SecurityError") setStatus("denied");
        else if (name === "NotFoundError" || name === "OverconstrainedError") setStatus("unavailable");
        else {
          setStatus("error");
          setDetail(e instanceof Error ? e.message : String(e));
        }
      }
    }
    start();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onCode]);

  return (
    <div className="modal scanmodal" role="dialog" aria-label="Scan een kaartje">
      <div className="panel scanpanel">
        <h2>Scan het kaartje</h2>
        <p className="note">Houd de QR-code op het kaartje voor de camera, door het folie heen.</p>
        <div className="scanview">
          {/* playsInline + muted: required for inline camera video on iOS Safari */}
          <video ref={videoRef} playsInline muted autoPlay />
          {status === "scanning" && <div className="scanframe" aria-hidden="true" />}
          {status !== "scanning" && (
            <div className="scanmsg">
              {status === "starting" && "Camera starten…"}
              {status === "denied" && "Geen toegang tot de camera. Sta camera toe in de instellingen van de iPad (Safari > Camera), of tik het artikel aan."}
              {status === "unavailable" && (detail || "Geen camera gevonden. Tik het artikel aan.")}
              {status === "error" && `Scannen lukt niet (${detail}). Tik het artikel aan.`}
            </div>
          )}
        </div>
        <div className="row">
          <button className="ghost" onClick={onClose}>
            Sluiten
          </button>
        </div>
      </div>
    </div>
  );
}
