import { useEffect, useState } from "react";

const getMatch = (query: string) =>
	typeof window !== "undefined" &&
	typeof window.matchMedia === "function" &&
	window.matchMedia(query).matches;

/** Subscribes to a CSS media query (e.g. mobile breakpoint). */
export const useMediaQuery = (query: string): boolean => {
	const [matches, setMatches] = useState(() => getMatch(query));

	useEffect(() => {
		if (
			typeof window === "undefined" ||
			typeof window.matchMedia !== "function"
		) {
			return;
		}
		const mediaQuery = window.matchMedia(query);
		const handleChange = () => setMatches(mediaQuery.matches);
		handleChange();
		mediaQuery.addEventListener("change", handleChange);
		return () => mediaQuery.removeEventListener("change", handleChange);
	}, [query]);

	return matches;
};

export default useMediaQuery;
