import { useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { Toaster, TooltipProvider } from "ui";
import { router } from "./router";
import { ThemeProvider, useTheme } from "./theme";
import { setUnauthorizedListener } from "../lib/api";
import { startRum, trackRoute } from "../lib/rum";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false },
    mutations: { retry: false },
  },
});

function Application() {
  const { theme } = useTheme();
  useEffect(() => {
    const stopRum = startRum();
    const unsubscribe = router.subscribe("onResolved", ({ toLocation }) => trackRoute(toLocation.pathname));
    setUnauthorizedListener(() => {
      queryClient.clear();
      if (!["/login", "/esqueci-senha"].includes(window.location.pathname) && !window.location.pathname.startsWith("/convite/")) void router.navigate({ to: "/login", replace: true });
    });
    return () => { unsubscribe(); stopRum(); setUnauthorizedListener(undefined); };
  }, []);
  return <><RouterProvider router={router} context={{ queryClient }} /><Toaster theme={theme} position="top-right" closeButton containerAriaLabel="Notificações do sistema" /></>;
}

export function App() {
  return <QueryClientProvider client={queryClient}><ThemeProvider><TooltipProvider delayDuration={300}><Application /></TooltipProvider></ThemeProvider></QueryClientProvider>;
}
