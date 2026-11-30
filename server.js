require('dotenv').config();
const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt'); // If bcrypt will not install on a teammate's PC, use 'bcryptjs' instead (same functions)
const jwt = require('jsonwebtoken');


// Import your Member model from models.js
const { Member, Attendance } = require('./models');

// FIXED: stop right away if a needed secret is missing.
// Without JWT_SECRET, every login would fail with a confusing server error.
for (const name of ['MONGO_URI', 'JWT_SECRET']) {
    if (!process.env[name]) {
        console.error(`❌ Missing ${name} in your .env file.`);
        process.exit(1);
    }
}

const app = express();

app.use(express.json());
app.use((req, res, next) => {
    const p = req.path.toLowerCase();
    const blocked = ['/server.js', '/models.js', '/package.json', '/package-lock.json', '/readme.md'];
    if (blocked.includes(p) || p.startsWith('/node_modules')) return res.status(404).end();
    next();
});
app.use(express.static(__dirname));
console.log("Serving files from:", __dirname);

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/index.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// FIXED: one helper, so emails are cleaned the same way everywhere
function cleanEmail(value) {
    return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

// ==========================================
// TEST ROUTE: proves the browser can reach the server
// ==========================================
app.get('/api/ping', (req, res) => {
    res.json({ message: 'Server is alive.' });
});

// ==========================================
// ROUTE 1: DEV-ONLY REGISTER (for making test accounts on your own computer)
// ==========================================
// FIXED: this route only exists when ALLOW_DEV_REGISTER=true is in your .env,
// and it NEVER accepts a role from the request. Everyone it creates is a "member".
// To make an admin: create the account here, then change its role to "admin"
// by hand in Atlas (Browse Collections > members > edit the document).
// Turn it off (remove the line from .env) before you deploy.
if (process.env.ALLOW_DEV_REGISTER === 'true') {
    app.post('/api/register', async (req, res) => {
        try {
            const body = req.body || {};
            const name = typeof body.name === 'string' ? body.name.trim() : '';
            const email = cleanEmail(body.email);
            const password = body.password;

            // FIXED: check the inputs exist before using them
            if (!name || !email || typeof password !== 'string' || password.length < 8) {
                return res.status(400).json({
                    message: 'Name, email and a password of at least 8 characters are required.'
                });
            }

            // 1. Check if email already exists
            const existingUser = await Member.findOne({ email });
            if (existingUser) {
                return res.status(400).json({ message: 'Email is already registered.' });
            }

            // 2. Scramble the password before saving
            const passwordHash = await bcrypt.hash(password, 10);

            // 3. Create and save the new user (always a member)
            const newMember = await Member.create({
                name,
                email,
                passwordHash,
                role: 'member'
            });

            res.status(201).json({ message: 'Registration successful!', memberId: newMember._id });
        } catch (error) {
            // FIXED: details go to YOUR terminal, not to the browser
            console.error('Register error:', error);
            res.status(500).json({ message: 'Server error during registration.' });
        }
    });

    console.log('⚠️  Dev register route is ON (ALLOW_DEV_REGISTER=true). Turn it off before deploying.');
}

// ==========================================
// ROUTE 2: LOGIN EXISTING USER
// ==========================================
app.post('/api/login', async (req, res) => {
    try {
        console.log("LOGIN ATTEMPT:", req.body);
        const body = req.body || {};
        const email = cleanEmail(body.email);
        const password = body.password;

        // FIXED: check the inputs exist (bcrypt.compare crashes on a missing password)
        if (!email || typeof password !== 'string' || !password) {
            return res.status(400).json({ message: 'Please enter your email and password.' });
        }

        // Same message for every failure, so nobody can learn which emails exist
        const fail = () => res.status(401).json({ message: 'Invalid email or password.' });

        // 1. Find the user by email
        const user = await Member.findOne({ email });
        console.log("Looking for:", email);

if (!user) {
    console.log("Result: no account found with that email");
} else if (user.isActive === false) {
    console.log("Result:", user.email, "is DEACTIVATED, login will be rejected");
} else {
    console.log("Result:", user.email, "is ACTIVE");
}
        // FIXED: deactivated accounts cannot log in
        // (=== false, so old documents without the isActive field still work)
        if (!user || user.isActive === false) {
            return fail();
        }

        // 2. Compare typed password with the scrambled password in MongoDB
        const isMatch = await bcrypt.compare(password, user.passwordHash);
        if (!isMatch) {
            return fail();
        }

        // 3. Create a secure login token (it carries the id and the role)
        const token = jwt.sign(
            { id: user._id, role: user.role },
            process.env.JWT_SECRET,
            { expiresIn: '1d' }
        );

        // 4. Send token and user role back to the frontend
       res.json({
            success: true,
            message: 'Login successful!',
            token,
            role: user.role,
            name: user.name,
            mustChangePassword: user.mustChangePassword === true
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ message: 'Server error during login.' });
    }
});
function todayManila() {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }); // "2026-11-29"
}

function addDays(dateText, days) {
    const d = new Date(dateText + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}

async function authRequired(req, res, next) {
    try {
        const header = req.headers.authorization || '';
        const token = header.startsWith('Bearer ') ? header.slice(7) : '';
        if (!token) return res.status(401).json({ message: 'Please log in.' });

        let payload;
        try {
            payload = jwt.verify(token, process.env.JWT_SECRET);
        } catch {
            return res.status(401).json({ message: 'Session expired. Please log in again.' });
        }

        const user = await Member.findById(payload.id);   // role is read fresh from the database
        if (!user || user.isActive === false) {
            return res.status(401).json({ message: 'Account not available.' });
        }
        req.user = user;
        next();
    } catch (error) {
        console.error('Auth error:', error);
        res.status(500).json({ message: 'Server error.' });
    }
}

function adminOnly(req, res, next) {
    if (req.user.role !== 'admin') return res.status(403).json({ message: 'Admins only.' });
    next();
}

app.get('/api/admin/dashboard', authRequired, adminOnly, async (req, res) => {
    try {
        const today = todayManila();
        const rangeStart = new Date(today + 'T00:00:00+08:00');
        const rangeEnd = new Date(addDays(today, 7) + 'T23:59:59.999+08:00');

        const expiringFilter = {
            role: 'member',
            isActive: { $ne: false },
            membershipExpiry: { $gte: rangeStart, $lte: rangeEnd }
        };

        const [insideNow, visitsToday, expiringCount, expiringMembers, visits] = await Promise.all([
            Attendance.countDocuments({ date: today, timeOut: null }),
            Attendance.countDocuments({ date: today }),
            Member.countDocuments(expiringFilter),
            Member.find(expiringFilter).select('name membershipExpiry').sort({ membershipExpiry: 1 }).limit(10),
            Attendance.find({ date: today }).populate('memberId', 'name').sort({ timeIn: -1 })
        ]);

        res.json({
            insideNow,
            visitsToday,
            expiringCount,
            expiringSoon: expiringMembers.map(m => ({ id: m._id, name: m.name, expiry: m.membershipExpiry })),
            todaysAttendance: visits.map(v => ({
                id: v._id,
                name: v.memberId ? v.memberId.name : '(unknown member)',
                timeIn: v.timeIn,
                timeOut: v.timeOut || null
            }))
        });
    } catch (error) {
        console.error('Dashboard error:', error);
        res.status(500).json({ message: 'Server error loading the dashboard.' });
    }
});
// FIXED: connect to the database first, and only then start listening
const PORT = process.env.PORT || 3000;

mongoose.connect(process.env.MONGO_URI)
    .then(() => {
        console.log('✅ Connected to MongoDB Atlas!');
        app.listen(PORT, () => {
            console.log(`🚀 Server is running on http://localhost:${PORT}`);
        });
    })
    .catch(err => {
        console.error('❌ Database connection error:', err.message);
        process.exit(1);
    });

    // ROUTE: MEMBER SCANS PRINTED GYM QR (TIME IN / TIME OUT)
    const GYM_QR_TOKEN = process.env.GYM_QR_TOKEN || 'GYMWRATH_MAIN_ENTRANCE_QR'; // Default token for testing
    const COOLDOWN_MINUTES = 5; // Minimum time between scans to prevent accidental double scans
 
    app.post('/api/attendance/scan', authRequired, async (req, res) => {
        try {
            const { qrCode } = req.body;
            //1. Check if they scanned Official GYM QR
            if (qrCode !== GYM_QR_TOKEN) {
                return res.status(400).json({message: 'Invalid QR code.'});
            }
            const member = req.user;
            const today = todayManila();
            const now = new Date();
            const cooldownMs = COOLDOWN_MINUTES * 60 * 1000;
            //2. Check if the member has an active session today
            const activeSession = await Attendance.findOne({
                memberId: member._id,
                date: today,
                timeOut: null
            });
 
            if (activeSession) {
                // Prevent double scan within cooldown period
                const elapsed = now - new Date(activeSession.timeIn);
                if (elapsed < cooldownMs) {
                    const waitMins = Math.ceil((cooldownMs - elapsed) / 60000);
                    return res.status(429).json({
                        message: `Please wait ${waitMins} more minute(s) before scanning again.`
                    });
                }
                // Valid second scan to time out
                activeSession.timeOut = now;
                await activeSession.save();
                return res.json({
                    action: 'timeOut',
                    message: `Goodbye, ${member.name}! You have successfully timed out.`,
                    date: today,
                    timeout: activeSession.timeOut
                 });
            } else {
                // Prevent immediate re-entry Time In right after Time Out
                const lastSession = await Attendance.findOne({
                    memberId: member._id,
                    date: today,
                    timeOut: { $ne: null }
                }).sort({ timeIn: -1 });
 
                if (lastSession) {
                    const elapsedSinceOut = now - new Date(lastSession.timeOut);
                    if (elapsedSinceOut < cooldownMs){
                        const waitMins = Math.ceil((cooldownMs - elapsedSinceOut) / 60000);
                        return res.status(429).json({
                            message: `Please wait ${waitMins} more minute(s) before scanning again.`
                        });
                       
                    }
                    }
                 // Valid first scan -> TIME IN
                const newVisit = await Attendance.create({
                    memberId: member._id,
                    date: today,
                    timeIn: now,
                    timeOut: null
                });
                return res.status(201).json({
                    action: 'timeIn',
                    message: `Welcome, ${member.name}! You have successfully timed in.`,
                    date: today,
                    timein: newVisit.timeIn
                });
            }
 
    } catch (error) {
        console.error('Attendance scan error:', error);
        res.status(500).json({ message: 'Server error recording attendance.' });
    }
});
