import { type SVGProps } from "react"
import { cn } from "@/lib/utils"

export function JarvisLogo({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("size-4 shrink-0", className)}
      {...props}
    >
      {/* 科技感外环定子/刻度 */}
      <circle
        cx="12"
        cy="12"
        r="9.5"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeDasharray="4 2"
        className="opacity-40"
      />
      {/* 核心内环反应堆 */}
      <circle
        cx="12"
        cy="12"
        r="6.5"
        stroke="currentColor"
        strokeWidth="1.5"
        className="opacity-80"
      />
      {/* 六边形晶格/能量聚焦棱镜 */}
      <path
        d="M12 7.5L15.8971 9.75V14.25L12 16.5L8.10289 14.25V9.75L12 7.5Z"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
        className="opacity-90"
      />
      {/* 核心反应堆聚光原点 */}
      <circle cx="12" cy="12" r="1.8" fill="currentColor" />
    </svg>
  )
}

export function JarvisWaveIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("size-4 shrink-0", className)}
      {...props}
    >
      <path d="M4 10v4" className="opacity-40" />
      <path d="M8 7v10" className="opacity-70" />
      <path d="M12 4v16" />
      <path d="M16 7v10" className="opacity-70" />
      <path d="M20 10v4" className="opacity-40" />
    </svg>
  )
}
