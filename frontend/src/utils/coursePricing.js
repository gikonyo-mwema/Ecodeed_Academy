// Lowest price (KES) a paid course may have. The backend enforces the same rule
// through MIN_COURSE_PRICE; docker-compose.yml lowers both for development.
export const MIN_COURSE_PRICE = Number(import.meta.env.VITE_MIN_COURSE_PRICE) || 100;
