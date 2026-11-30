"use client";

import { Camera, CameraOff } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ScanSource } from "@/domains/lookup/scan-gate";

type Props = {
  onScan: (code: string, source: ScanSource) => void;
  disabled?: boolean;
  /** Lets the parent return focus here after other actions, so the next wedge-scanner scan isn't lost. */
  inputRef?: RefObject<HTMLInputElement | null>;
};

/**
 * USB/Bluetooth scanners in keyboard mode "type" the code and press Enter into the focused input.
 * The camera (HTTPS or localhost only) is loaded on demand.
 */
export function ScanInput({ onScan, disabled, inputRef: externalRef }: Props) {
  const [value, setValue] = useState("");
  const [camera, setCamera] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const ownRef = useRef<HTMLInputElement>(null);
  const inputRef = externalRef ?? ownRef;
  const videoRef = useRef<HTMLVideoElement>(null);
  const onScanRef = useRef(onScan);
  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    if (!camera || !videoRef.current) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    import("@zxing/browser")
      .then(async ({ BrowserMultiFormatReader }) => {
        const controls = await new BrowserMultiFormatReader().decodeFromVideoDevice(undefined, videoRef.current!, (result) => {
          if (result) onScanRef.current(result.getText(), "camera");
        });
        if (cancelled) controls.stop();
        else stop = () => controls.stop();
      })
      .catch(() => {
        setCameraError("Couldn't open the camera. Allow camera access, or use a scanner or type the code.");
        setCamera(false);
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [camera]);

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="scan">Scan or type a code</Label>
      <div className="flex gap-2">
        <Input
          id="scan"
          ref={inputRef}
          autoFocus
          autoComplete="off"
          inputMode="text"
          disabled={disabled}
          value={value}
          placeholder="IMEI, barcode or model number, then Enter"
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            const code = value;
            setValue("");
            if (code.trim()) onScan(code, "keyboard");
            inputRef.current?.focus();
          }}
        />
        <Button type="button" variant="outline" onClick={() => setCamera((c) => !c)}>
          {camera ? <CameraOff /> : <Camera />}
          {camera ? "Stop camera" : "Use camera"}
        </Button>
      </div>
      {cameraError && <p className="text-sm text-destructive">{cameraError}</p>}
      {camera && <video ref={videoRef} className="aspect-video w-full max-w-md rounded-lg bg-black" muted playsInline />}
    </div>
  );
}
