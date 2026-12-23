import { BrowserRouter as Router, Routes, useNavigate } from "react-router-dom";
import { routes } from "./routes";
import { mapRoutes } from "./utils/router";
import { useEffect } from "react";
import { useAuthStore } from "./store/useAuthStore";
import { useServerStatus } from "./store/useServerStatus";

const AppRoutes = () => {
	const navigate = useNavigate();
	const { checkAuth, clearAuthState } = useAuthStore();
	const startProbe = useServerStatus((state) => state.startProbe);

	useEffect(() => {
		// Warm the API while the visitor reads the page, then check the session.
		void startProbe();
		void checkAuth();
	}, [checkAuth, startProbe]);

	useEffect(() => {
		const handleForcedLogout = () => {
			clearAuthState();
			navigate("/login");
		};

		window.addEventListener("auth:logout", handleForcedLogout);
		return () => window.removeEventListener("auth:logout", handleForcedLogout);
	}, [clearAuthState, navigate]);

	return <Routes>{mapRoutes(routes)}</Routes>;
};

const App = () => {
	return (
		<Router>
			<AppRoutes />
		</Router>
	);
};

export default App;
