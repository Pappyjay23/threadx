import { useAuthStore } from "@/store/useAuthStore";
import { Navigate, Outlet } from "react-router-dom";

const PublicRoute = () => {
	const { isAuthenticated, isLoading } = useAuthStore();

	if (!isLoading && isAuthenticated) return <Navigate to='/' replace />;

	// Public pages render immediately, even while the session check is
	// still running against a possibly sleeping API.
	return <Outlet />;
};

export default PublicRoute;
