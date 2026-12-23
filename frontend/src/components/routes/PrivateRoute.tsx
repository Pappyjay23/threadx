import { useAuthStore } from "@/store/useAuthStore";
import { Navigate, Outlet } from "react-router-dom";

const PrivateRoute = () => {
	const { isAuthenticated, isLoading } = useAuthStore();

	if (!isLoading && isAuthenticated) return <Outlet />;

	// While the session check is in flight (the API may be waking from a
	// free-tier sleep) or when signed out, show the public landing page
	// immediately instead of blocking on a spinner.
	return <Navigate to='/landing' replace />;
};

export default PrivateRoute;
