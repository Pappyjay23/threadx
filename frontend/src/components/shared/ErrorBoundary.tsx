import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
	children: ReactNode;
}

interface ErrorBoundaryState {
	hasError: boolean;
}

/**
 * Catches unexpected render/lifecycle errors anywhere in the tree so a single
 * broken component never leaves the user on a blank white screen.
 */
class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
	state: ErrorBoundaryState = { hasError: false };

	static getDerivedStateFromError(): ErrorBoundaryState {
		return { hasError: true };
	}

	componentDidCatch(error: Error, info: ErrorInfo) {
		console.error("Unhandled UI error:", error, info.componentStack);
	}

	render() {
		if (!this.state.hasError) {
			return this.props.children;
		}

		return (
			<section
				role='alert'
				aria-live='assertive'
				className='relative min-h-svh w-full bg-[#060415] text-white flex items-center justify-center overflow-hidden px-4'>
				<div className='absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-[#7556d3]/10 rounded-full blur-[140px] pointer-events-none' />

				<div className='relative z-10 flex flex-col items-center text-center max-w-md'>
					<h1 className='font-semibold tracking-tight text-[1.75rem] md:text-[2.25rem] text-primary'>
						Something went wrong
					</h1>
					<p className='text-sm text-zinc-400 leading-relaxed mt-3'>
						An unexpected error interrupted ThreadX. Reloading usually fixes
						it — your conversations are safe.
					</p>
					<button
						type='button'
						onClick={() => window.location.reload()}
						className='mt-8 border border-primary/50 text-zinc-300 hover:text-white hover:border-primary rounded-full px-8 py-2.5 text-sm font-semibold transition-colors cursor-pointer'>
						Reload ThreadX
					</button>
				</div>
			</section>
		);
	}
}

export default ErrorBoundary;
