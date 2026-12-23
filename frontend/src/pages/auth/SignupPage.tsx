import GoogleAuthButton from "@/components/auth/GoogleAuthButton";
import LazyImage from "@/components/chat/LazyImage";
import ServerStatusNote from "@/components/shared/ServerStatusNote";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { hasGoogleAuth } from "@/config/env";
import { signupSchema, type SignupFormData } from "@/schemas/authSchema";
import { useAuthStore } from "@/store/useAuthStore";
import { useServerStatus } from "@/store/useServerStatus";
import { useState } from "react";
import { LuLoader } from "react-icons/lu";
import { Link, useNavigate } from "react-router-dom";

const SignupPage = () => {
	const navigate = useNavigate();
	const { signup, googleLogin } = useAuthStore();
	const apiStatus = useServerStatus((state) => state.status);

	const [formData, setFormData] = useState<SignupFormData>({
		firstName: "",
		lastName: "",
		email: "",
		password: "",
	});
	const [errors, setErrors] = useState<
		Partial<Record<keyof SignupFormData, string>>
	>({});
	const [isSubmitting, setIsSubmitting] = useState(false);

	const validateField = (name: keyof SignupFormData, value: string) => {
		const result = signupSchema.safeParse({ ...formData, [name]: value });

		if (!result.success) {
			const fieldError = result.error.issues.find(
				(issue) => issue.path[0] === name,
			);
			setErrors((prev) => ({ ...prev, [name]: fieldError?.message || "" }));
		} else {
			setErrors((prev) => ({ ...prev, [name]: "" }));
		}
	};

	const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		const { name, value } = e.target;
		setFormData((prev) => ({ ...prev, [name]: value }));
		validateField(name as keyof SignupFormData, value);
	};

	const onSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		setIsSubmitting(true);

		const result = signupSchema.safeParse(formData);

		if (!result.success) {
			const fieldErrors: Partial<Record<keyof SignupFormData, string>> = {};
			result.error.issues.forEach((err) => {
				const field = err.path[0] as keyof SignupFormData;
				fieldErrors[field] = err.message;
			});
			setErrors(fieldErrors);
			setIsSubmitting(false);
			return;
		}

		try {
			await signup(
				result.data.firstName,
				result.data.lastName,
				result.data.email,
				result.data.password,
			);
			navigate("/");
		} catch {
			// The auth store already surfaced a toast for the failure.
		} finally {
			setIsSubmitting(false);
		}
	};

	return (
		<div className='relative min-h-svh bg-[#060415] text-white flex items-center overflow-hidden selection:bg-[#7556d3]/30'>
			<div className='absolute top-1/3 left-1/4 -translate-x-1/2 -translate-y-1/2 w-150 h-150 bg-[#7556d3]/5 rounded-full blur-[140px] pointer-events-none' />
			<div className='absolute bottom-12 right-1/4 w-100 h-100 bg-[#6347b7]/5 rounded-full blur-[120px] pointer-events-none' />

			<div className='container mx-auto px-4 md:px-12 xl:px-16 w-full z-10 py-6 lg:py-0'>
				<div className='grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-center'>
					<div className='hidden lg:flex flex-col items-start lg:col-span-5 space-y-6 max-w-md'>
						<Link to='/landing' className='flex items-center gap-2 group'>
							<div className='relative h-10 w-10 rounded-[10px] bg-[#0c0926] border border-[#7556d3]/20 group-hover:border-[#7556d3]/50 transition-colors duration-300 overflow-hidden'>
								<LazyImage
									src='logo.png'
									alt='ThreadX'
									className='h-full w-full object-cover'
								/>
							</div>
							<div className='flex flex-col'>
								<span className='text-xl font-semibold tracking-tight text-white/95'>
									ThreadX
								</span>
								<span className='text-xs text-zinc-500 group-hover:text-[#a286f7] transition-colors duration-300'>
									← Back to Overview
								</span>
							</div>
						</Link>

						<h2 className='text-4xl font-semibold tracking-tighter leading-tight pt-4'>
							Simplicity is the ultimate premium feature.
						</h2>

						<p className='text-sm text-zinc-400 leading-relaxed'>
							Join a workspace calculated for deep focus. Access persistent
							architecture, automated contextual threading, and millisecond
							message delivery.
						</p>
					</div>

					<div className='col-span-1 lg:col-span-7 flex justify-center lg:justify-end w-full'>
						<div className='w-full max-w-115 rounded-3xl border border-white/5 bg-[#0e0b24]/30 p-8 md:p-10 backdrop-blur-xl shadow-2xl'>
							<div className='flex lg:hidden items-center justify-center mb-8'>
								<Link
									to='/landing'
									className='text-[10px] font-medium text-zinc-200 hover:text-white transition-colors'>
									<div className='flex flex-col items-center gap-2'>
										<LazyImage
											src='logo.png'
											alt='ThreadX'
											className='h-8 w-8 rounded-lg object-contain'
										/>
										<span className='text-xl font-bold tracking-tighter'>
											ThreadX
										</span>
									</div>
								</Link>
							</div>

							<div className='space-y-1 mb-8 text-center'>
								<h1 className='text-xl md:text-2xl font-semibold tracking-tight text-white'>
									Create your account
								</h1>
								<p className='text-[10px] md:text-xs text-zinc-400 text-center'>
									Fill in your workspace credentials to begin.
								</p>
							</div>

							<ServerStatusNote className='mb-4' />

							{hasGoogleAuth && (
								<>
									<GoogleAuthButton
										onCredential={async (credential) => {
											await googleLogin(credential);
											navigate("/");
										}}
									/>

									<div className='relative flex items-center my-6'>
										<div className='grow border-t border-white/5'></div>
										<span className='shrink mx-4 text-[10px] uppercase font-bold tracking-widest text-zinc-500 select-none'>
											or configure mail
										</span>
										<div className='grow border-t border-white/5'></div>
									</div>
								</>
							)}

							<form className='space-y-4' onSubmit={onSubmit}>
								<div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
									<div className='space-y-1.5'>
										<label
											htmlFor='firstName'
											className='text-[9px] md:text-[11px] font-semibold tracking-wider uppercase text-zinc-400 block px-1'>
											First Name
										</label>
										<Input
											type='text'
											placeholder='John'
											id='firstName'
											name='firstName'
											value={formData.firstName}
											onChange={handleInputChange}
										/>
										{errors.firstName && (
											<p className='text-[10px] text-red-400 px-1'>
												{errors.firstName}
											</p>
										)}
									</div>
									<div className='space-y-1.5'>
										<label
											htmlFor='lastName'
											className='text-[9px] md:text-[11px] font-semibold tracking-wider uppercase text-zinc-400 block px-1'>
											Last Name
										</label>
										<Input
											type='text'
											placeholder='Doe'
											id='lastName'
											name='lastName'
											value={formData.lastName}
											onChange={handleInputChange}
										/>
										{errors.lastName && (
											<p className='text-[10px] text-red-400 px-1'>
												{errors.lastName}
											</p>
										)}
									</div>
								</div>

								<div className='space-y-1.5'>
									<label
										htmlFor='email'
										className='text-[9px] md:text-[11px] font-semibold tracking-wider uppercase text-zinc-400 block px-1'>
										Email Address
									</label>
									<Input
										type='email'
										placeholder='name@domain.com'
										id='email'
										name='email'
										value={formData.email}
										onChange={handleInputChange}
									/>
									{errors.email && (
										<p className='text-[10px] text-red-400 px-1'>
											{errors.email}
										</p>
									)}
								</div>

								<div className='space-y-1.5'>
									<label
										htmlFor='password'
										className='text-[9px] md:text-[11px] font-semibold tracking-wider uppercase text-zinc-400 block px-1'>
										Password
									</label>
									<Input
										type='password'
										placeholder='••••••••••••'
										id='password'
										name='password'
										value={formData.password}
										onChange={handleInputChange}
									/>
									{errors.password && (
										<p className='text-[10px] text-red-400 px-1'>
											{errors.password}
										</p>
									)}
								</div>

								<Button
									type='submit'
									disabled={isSubmitting}
									className='w-full mt-10! md:mt-6 py-3 shadow-lg shadow-[#7556d3]/10 text-xs flex items-center justify-center'>
									{isSubmitting ? (
										<>
											<LuLoader className='animate-spin text-sm mr-2' />
											{apiStatus === "ready"
												? "Creating account..."
												: "Waking server..."}
										</>
									) : (
										"Create Account"
									)}
								</Button>
							</form>

							<div className='mt-8 pt-4 border-t border-white/5 text-center'>
								<p className='text-xs text-zinc-400'>
									Already have an account?{" "}
									<Link
										to='/login'
										className='text-[#a286f7] hover:text-[#7556d3] font-medium transition-colors duration-200'>
										Sign In
									</Link>
								</p>
							</div>
						</div>
					</div>
				</div>
			</div>
		</div>
	);
};

export default SignupPage;
