import { ImageResponse } from "next/og";

export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          background: "#0B1B2B",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "column",
        }}
      >
        <div style={{ color: "#FAF6EE", fontSize: 16, fontWeight: 650, letterSpacing: -0.5 }}>RE</div>
        <div style={{ width: 16, height: 2, background: "#C9A24A", marginTop: 2 }} />
      </div>
    ),
    { ...size },
  );
}
