import type { ManagerConfig } from "@razzia/common/types/manager"
import { createContext, useContext, type ReactNode } from "react"

const ConfigContext = createContext<ManagerConfig | null>(null)

interface Props {
  children: ReactNode
  data: ManagerConfig
}

export const ConfigProvider = ({ children, data }: Props) => (
  <ConfigContext.Provider value={data}>{children}</ConfigContext.Provider>
)

export const useConfig = () => {
  const context = useContext(ConfigContext)

  if (context === null) {
    throw new Error("useConfig must be used within a ConfigProvider")
  }

  return context
}
