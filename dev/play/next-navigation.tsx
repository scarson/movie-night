// ABOUTME: Stands in for next/navigation on the play page: each phone has its own in-memory address,
// ABOUTME: because two phones share one page there and neither may change the real one.
import { createContext, useContext } from "react";

export interface PhoneAddress {
  url: URL;
  visit: (path: string) => void;
}

export const AddressContext = createContext<PhoneAddress | null>(null);

function useAddress(): PhoneAddress {
  const address = useContext(AddressContext);
  if (address === null) throw new Error("This screen is not inside a phone");
  return address;
}

export function useRouter() {
  const { visit } = useAddress();
  return { push: visit, replace: visit, prefetch: () => {}, back: () => visit("/"), forward: () => {}, refresh: () => {} };
}
export const usePathname = () => useAddress().url.pathname;
export const useSearchParams = () => useAddress().url.searchParams;
