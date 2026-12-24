// Runs before every test file. Explicit values win over backend/.env
// (dotenv does not override existing process.env keys), keeping tests
// deterministic and free of real third-party credentials.
process.env.NODE_ENV = "test";
process.env.PORT = "5001";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/threadx_test";
process.env.JWT_ACCESS_SECRET = "test-access-secret";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret";
process.env.JWT_ACCESS_TOKEN_EXPIRES_IN = "15m";
process.env.JWT_REFRESH_TOKEN_EXPIRES_IN = "7d";
process.env.CLIENT_URL = "http://localhost:5173";
process.env.SERVER_URL = "http://localhost:5001";

// Integrations are never called from unit/integration tests.
process.env.ARCJET_KEY = "";
process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
process.env.CLOUDINARY_API_KEY = "test-key";
process.env.CLOUDINARY_API_SECRET = "test-secret";
// Placeholder values: the Resend client requires a non-empty key at import time;
// email sending itself is mocked in tests.
process.env.RESEND_API_KEY = "re_test_placeholder";
process.env.RESEND_EMAIL_FROM = "test@example.com";
process.env.RESEND_EMAIL_FROM_NAME = "ThreadX Test";
process.env.NODEMAILER_EMAIL_FROM = "";
process.env.NODEMAILER_EMAIL_PASS = "";
process.env.NODEMAILER_EMAIL_FROM_NAME = "";
process.env.GOOGLE_CLIENT_ID = "test-google-client-id";
process.env.GOOGLE_CLIENT_SECRET = "test-google-client-secret";
process.env.SEED_DEMO = "false";
