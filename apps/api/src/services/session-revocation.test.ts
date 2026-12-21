// The API test script discovers src/services/*.test.ts. Import the middleware test
// here so session revocation stays in the standard test run without changing manifests.
import '../middleware/session.test.js';
