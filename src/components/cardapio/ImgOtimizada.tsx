import { useState, type ImgHTMLAttributes } from "react";
import { imagemOtimizada } from "@/lib/imagemOtimizada";

interface Props extends Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> {
  src: string;
  /** Displayed CSS width in px; the request asks for twice that for sharp phone screens. */
  largura: number;
  qualidade?: number;
}

/**
 * <img> that loads a resized copy and, if the resize ever fails, falls back to the original
 * so a product never shows a broken picture.
 */
export default function ImgOtimizada({ src, largura, qualidade, loading = "lazy", decoding = "async", onError, ...rest }: Props) {
  const otimizada = imagemOtimizada(src, largura, qualidade);
  const [usarOriginal, setUsarOriginal] = useState(false);

  return (
    <img
      {...rest}
      src={usarOriginal ? src : otimizada}
      loading={loading}
      decoding={decoding}
      onError={(e) => {
        if (!usarOriginal && otimizada !== src) {
          setUsarOriginal(true);
          return;
        }
        onError?.(e);
      }}
    />
  );
}
