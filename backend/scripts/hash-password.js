// Prints a bcrypt hash for a password. Use it to create the first admin / reviewer / partner staff
// account directly in the database (there is no public sign-up for staff roles).
//
//   npm run hash -- "MyStrongPass123"
import bcrypt from 'bcryptjs';

const password = process.argv[2];
if (!password) {
  console.error('Usage: npm run hash -- "<password>"');
  process.exit(1);
}
if (password.length < 8 || password.length > 72 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
  console.error('Password must be 8-72 characters and contain a letter and a digit.');
  process.exit(1);
}
console.log(bcrypt.hashSync(password, 10));
