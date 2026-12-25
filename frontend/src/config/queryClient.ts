import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			staleTime: 1000 * 60 * 5,
			// Keep visited conversations cached for 15 minutes so switching
			// back to a chat is instant.
			gcTime: 1000 * 60 * 15,
			retry: 1,
			refetchOnWindowFocus: false,
		},
	},
});

export default queryClient;
