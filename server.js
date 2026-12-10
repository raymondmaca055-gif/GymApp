require('dotenv').config();
const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt'); // If bcrypt will not install on a teammate's PC, use 'bcryptjs' instead (same functions)
const jwt = require('jsonwebtoken');
const QRCode = require('qrcode');
const crypto = require('crypto');

// CHANGED: Routine, FoodLog, Food, and BmiLog added
const { Member, Attendance, Gym, Routine, FoodLog, Food, BmiLog } = require('./models');

// Stop right away if a needed secret is missing.
for (const name of ['MONGO_URI', 'JWT_SECRET']) {
    if (!process.env[name]) {
        console.error(`❌ Missing ${name} in your .env file.`);
        process.exit(1);
    }
}

const app = express();

app.use(express.json());
//LIMIT YUNG SENDS NG REQUEST
function rateLimit({ windowMs, max, key, message }) {
    const hits = new Map();                                   // key -> { count, resetAt }

    // forget old entries, so the Map cannot grow forever
    setInterval(() => {
        const now = Date.now();
        for (const [k, entry] of hits) if (entry.resetAt <= now) hits.delete(k);
    }, windowMs).unref();

    return (req, res, next) => {
        const id = key ? key(req) : req.ip;
        const now = Date.now();

        let entry = hits.get(id);
        if (!entry || entry.resetAt <= now) {
            entry = { count: 0, resetAt: now + windowMs };
            hits.set(id, entry);
        }
        entry.count++;

        if (entry.count > max) {
            const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
            res.set('Retry-After', String(retryAfter));
            return res.status(429).json({
                message: message || `Too many requests. Please wait ${retryAfter} second(s) and try again.`
            });
        }
        next();
    };
}

//STOPS THE FLOOD BEFORE ANYTHING ELSE RUN
app.use('/api', rateLimit({ windowMs: 60 * 1000, max: 300 }));

const loginLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    key: (req) => req.ip + ':' + cleanEmail((req.body || {}).email),
    message: 'Too many login attempts. Please try again in a few minutes.'
});

const attendanceLimit = rateLimit({
    windowMs: 10 * 1000,
    max: 8,
    key: (req) => String(req.user._id),
    message: 'You are going too fast. Please wait a few seconds.'
});

app.use((req, res, next) => {
    const p = req.path.toLowerCase();
    const blocked = ['/server.js', '/models.js', '/package.json', '/package-lock.json', '/readme.md', '/.env'];
    if (blocked.includes(p) || p.startsWith('/node_modules')) return res.status(404).end();
    next();
});
//PREVENT YUNG BROWSER NA MAG SAVE NG COPY NUNG PAGE PARA DI NA MA BACK
app.use((req, res, next) => {
    if (req.path === '/' || req.path.toLowerCase().endsWith('.html')) {
        res.set('Cache-Control', 'no-store');
    }
    next();
});

app.use(express.static(__dirname));
console.log('Serving files from:', __dirname);

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/index.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// ==========================================
// SMALL HELPERS (used everywhere)
// ==========================================

// One helper, so emails are cleaned the same way everywhere
function cleanEmail(value) {
    return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

// Typed characters are searched as plain text, not as a pattern
function escapeRegex(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// DATE IS BASED SA PH MANILA
function todayManila() {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
}

// "YYYY-MM-DD" + days -> "YYYY-MM-DD"
function addDays(dateText, days) {
    const d = new Date(dateText + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}

// A Date from the database -> "YYYY-MM-DD" in Philippine time ('' if empty).
function dateText(d) {
    return d ? new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }) : '';
}

// MAKE NULL YUNG DATA PAG INVALID DATE
// (The round trip catches fake dates such as 2026-02-31.)
function parseDateOnly(text) {
    if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
    const d = new Date(text + 'T00:00:00Z');
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== text) return null;
    return d;
}

// Whole days from one "YYYY-MM-DD" to another.
function daysBetween(fromText, toText) {
    return Math.round((Date.parse(toText + 'T00:00:00Z') - Date.parse(fromText + 'T00:00:00Z')) / 86400000);
}

// Add months to a "YYYY-MM-DD" text. Jan 31 + 1 month = Feb 28 (or 29), not March 3.
function addMonths(text, months) {
    const [y, m, d] = text.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m + months, 0)).getUTCDate();   // last day of the target month
    return new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

// ==========================================
// TEST ROUTE: proves the browser can reach the server
// ==========================================
app.get('/api/ping', (req, res) => {
    res.json({ message: 'Server is alive.' });
});

// ==========================================
// DEV-ONLY REGISTER (for making test accounts on your own computer)
// ==========================================
//FOR TESTING ONLY PAG GUMAWA KA NG ACCOUNT = MEMBER AGAD
if (process.env.ALLOW_DEV_REGISTER === 'true') {
    app.post('/api/register', async (req, res) => {
        try {
            const body = req.body || {};
            const name = typeof body.name === 'string' ? body.name.trim() : '';
            const email = cleanEmail(body.email);
            const password = body.password;

            if (!name || !email || typeof password !== 'string' || password.length < 8) {
                return res.status(400).json({
                    message: 'Name, email and a password of at least 8 characters are required.'
                });
            }

            const existingUser = await Member.findOne({ email });
            if (existingUser) {
                return res.status(400).json({ message: 'Email is already registered.' });
            }

            const passwordHash = await bcrypt.hash(password, 10);

            const newMember = await Member.create({
                name,
                email,
                passwordHash,
                role: 'member'
            });

            res.status(201).json({ message: 'Registration successful!', memberId: newMember._id });
        } catch (error) {
            console.error('Register error:', error);
            res.status(500).json({ message: 'Server error during registration.' });
        }
    });

    console.log('⚠️  Dev register route is ON (ALLOW_DEV_REGISTER=true). Turn it off before deploying.');
}

// ==========================================
// LOGIN ROUTE
// ==========================================
app.post('/api/login', loginLimit, async (req, res) => {
    try {
        // email that was tried. They are removed on purpose (data privacy).
        const body = req.body || {};
        const email = cleanEmail(body.email);
        const password = body.password;

        if (!email || typeof password !== 'string' || !password) {
            return res.status(400).json({ message: 'Please enter your email and password.' });
        }

        // Same message for every failure, so nobody can learn which emails exist
        const fail = () => res.status(401).json({ message: 'Invalid email or password.' });

        const user = await Member.findOne({ email });

        // Deactivated accounts cannot log in for now.
        // (=== false, so old documents without the isActive field still work)
        if (!user) {
            return fail();
        }

        const isMatch = await bcrypt.compare(password, user.passwordHash);
        if (!isMatch) {
            return fail();
        }

        const token = jwt.sign(
            { id: user._id, role: user.role },
            process.env.JWT_SECRET,
            { expiresIn: '1d' }
        );

        res.json({
            success: true,
            message: 'Login successful!',
            token,
            role: user.role,
            name: user.name,
            mustChangePassword: user.mustChangePassword === true,
            status: user.role === 'member' ? membershipStatus(user).status : null
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ message: 'Server error during login.' });
    }
});

// ==========================================
// AUTH MIDDLEWARE
// ==========================================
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
        if (!user) {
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

function activeMemberOnly(req, res, next) {
    if (req.user.role === 'member' && membershipStatus(req.user).status === 'deactivated') {
        return res.status(403).json({
            message: 'Your membership is deactivated. Please renew at the front desk.',
            status: 'deactivated'
        });
    }
    next();
}

// =====================================================================
// MEMBER MANAGEMENT ROUTE
// =====================================================================

const DEFAULT_SETTINGS = { openTime: '06:00', closeTime: '21:00', graceDays: 3 };
let gymSettings = { ...DEFAULT_SETTINGS };

async function loadSettings() {
    const gym = await Gym.findOne();
    gymSettings = gym
        ? { openTime: gym.openTime, closeTime: gym.closeTime, graceDays: gym.graceDays }
        : { ...DEFAULT_SETTINGS };
}

// Membership status is CALCULATED every time, never stored.
function membershipStatus(member) {
    if (member.isActive === false) return { status: 'deactivated', graceDaysLeft: null };

    const expiry = dateText(member.membershipExpiry);
    if (!expiry) return { status: 'deactivated', graceDaysLeft: null };

    const today = todayManila();
    if (today <= expiry) return { status: 'active', graceDaysLeft: null };   // "YYYY-MM-DD" text compares correctly

    const daysSinceExpiry = daysBetween(expiry, today);
    if (daysSinceExpiry <= gymSettings.graceDays) {
        return { status: 'grace', graceDaysLeft: gymSettings.graceDays - daysSinceExpiry };
    }
    return { status: 'deactivated', graceDaysLeft: null };
}

// What the browser is allowed to see about a member (never passwordHash).
function memberToJson(m) {
    const { status, graceDaysLeft } = membershipStatus(m);
    return {
        id: m._id,
        name: m.name,
        email: m.email,
        birthdate: dateText(m.birthdate),
        heightCm: m.heightCm ?? '',
        membershipStart: dateText(m.membershipStart),
        membershipExpiry: dateText(m.membershipExpiry),
        isActive: m.isActive !== false,
        status,
        graceDaysLeft
    };
}

// The browser form also checks things, but anyone can send a request without the form,
// so the server must check everything again.
function validateMemberBody(body) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = cleanEmail(body.email);
    if (!name) return { error: 'Name is required.' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Enter a valid email address.' };

    const membershipStart = parseDateOnly(body.membershipStart);
    const membershipExpiry = parseDateOnly(body.membershipExpiry);
    if (!membershipStart || !membershipExpiry) return { error: 'Start date and expiry date are required.' };
    if (membershipExpiry < membershipStart) return { error: 'Expiry date cannot be before the start date.' };

    let birthdate;                                   // optional
    if (body.birthdate) {
        birthdate = parseDateOnly(body.birthdate);
        if (!birthdate || dateText(birthdate) > todayManila()) return { error: 'Enter a valid birthdate.' };
    }


    return { data: { name, email, membershipStart, membershipExpiry, birthdate } };
}

function validPassword(value) {
    return typeof value === 'string' && value.length >= 8 && value.length <= 72;   // bcrypt ignores anything past 72
}

// ---------- LIST + SEARCH + STATUS FILTER ----------
// PARA SA SEARCHING AND STATUS FILTER
app.get('/api/admin/members', authRequired, adminOnly, async (req, res) => {
    try {
        const filter = { role: 'member' };           // admin accounts are not managed on this page

        const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
        if (search) {
            const safe = escapeRegex(search);
            filter.$or = [{ name: new RegExp(safe, 'i') }, { email: new RegExp(safe, 'i') }];
        }

        const members = await Member.find(filter).select('-passwordHash').sort({ name: 1 });
        let list = members.map(memberToJson);

        // Status is calculated, not stored, so the database cannot filter by it: we filter here.
        const wanted = req.query.status;
        if (['active', 'grace', 'deactivated'].includes(wanted)) {
            list = list.filter(m => m.status === wanted);
        }

        res.json({ members: list });
    } catch (error) {
        console.error('List members error:', error);
        res.status(500).json({ message: 'Server error loading members.' });
    }
});

// ---------- CREATE ACCOUNT ----------
app.post('/api/admin/members', authRequired, adminOnly, async (req, res) => {
    try {
        const body = req.body || {};
        const { error, data } = validateMemberBody(body);
        if (error) return res.status(400).json({ message: error });

        if (!validPassword(body.password)) {
            return res.status(400).json({ message: 'Temporary password must be 8 to 72 characters.' });
        }
        if (await Member.findOne({ email: data.email })) {
            return res.status(400).json({ message: 'Email is already registered.' });
        }

        const passwordHash = await bcrypt.hash(body.password, 10);
        const member = await Member.create({
            ...data,
            passwordHash,
            role: 'member',               // always a member, never taken from the browser
            isActive: true,
            mustChangePassword: true      // they must choose their own password at first login
        });

        res.status(201).json({ message: 'Member added.', member: memberToJson(member) });
    } catch (error) {
        if (error.code === 11000) return res.status(400).json({ message: 'Email is already registered.' });
        console.error('Create member error:', error);
        res.status(500).json({ message: 'Server error creating the member.' });
    }
});

// ---------- EDIT ACCOUNT (a blank password means "keep the current one") ----------
app.put('/api/admin/members/:id', authRequired, adminOnly, async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid member id.' });

        const member = await Member.findOne({ _id: req.params.id, role: 'member' });
        if (!member) return res.status(404).json({ message: 'Member not found.' });

        const body = req.body || {};
        const { error, data } = validateMemberBody(body);
        if (error) return res.status(400).json({ message: error });

        if (data.email !== member.email && await Member.findOne({ email: data.email })) {
            return res.status(400).json({ message: 'Email is already registered.' });
        }

        member.name = data.name;
        member.email = data.email;
        member.birthdate = data.birthdate;
        member.membershipStart = data.membershipStart;
        member.membershipExpiry = data.membershipExpiry;

        if (body.password) {
            if (!validPassword(body.password)) {
                return res.status(400).json({ message: 'Temporary password must be 8 to 72 characters.' });
            }
            member.passwordHash = await bcrypt.hash(body.password, 10);
            member.mustChangePassword = true;
        }

        await member.save();
        res.json({ message: 'Member updated.', member: memberToJson(member) });
    } catch (error) {
        if (error.code === 11000) return res.status(400).json({ message: 'Email is already registered.' });
        console.error('Edit member error:', error);
        res.status(500).json({ message: 'Server error updating the member.' });
    }
});

// ---------- RENEW MEMBERSHIP ----------

app.post('/api/admin/members/:id/renew', authRequired, adminOnly, async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid member id.' });

        const member = await Member.findOne({ _id: req.params.id, role: 'member' });
        if (!member) return res.status(404).json({ message: 'Member not found.' });

        const raw = (req.body || {}).months;
        const months = raw === undefined ? 1 : Number(raw);
        if (!Number.isInteger(months) || months < 1 || months > 24) {
            return res.status(400).json({ message: 'Months must be a whole number from 1 to 24.' });
        }

        const today = todayManila();
        const currentExpiry = dateText(member.membershipExpiry);
        const base = currentExpiry && currentExpiry >= today ? currentExpiry : today;

        member.membershipExpiry = parseDateOnly(addMonths(base, months));
        await member.save();

        res.json({ message: 'Membership renewed.', member: memberToJson(member) });
    } catch (error) {
        console.error('Renew error:', error);
        res.status(500).json({ message: 'Server error renewing the membership.' });
    }
});

// ---------- DEACTIVATE / ACTIVATE (members are never deleted) ----------
app.put('/api/admin/members/:id/active', authRequired, adminOnly, async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid member id.' });
        if (typeof (req.body || {}).isActive !== 'boolean') {
            return res.status(400).json({ message: 'isActive must be true or false.' });
        }

        const member = await Member.findOne({ _id: req.params.id, role: 'member' });
        if (!member) return res.status(404).json({ message: 'Member not found.' });

        member.isActive = req.body.isActive;
        await member.save();

        res.json({ message: member.isActive ? 'Member activated.' : 'Member deactivated.', member: memberToJson(member) });
    } catch (error) {
        console.error('Toggle active error:', error);
        res.status(500).json({ message: 'Server error.' });
    }
});

app.get('/api/me', authRequired, async (req, res) => {
    try {
        const me = memberToJson(req.user);
        me.role = req.user.role;
        me.photoUrl = req.user.photoUrl || null;
        me.mustChangePassword = req.user.mustChangePassword === true;

        if (req.user.role !== 'member') {
            me.status = null;
            me.graceDaysLeft = null;
        }
        res.json(me);
    } catch (error) {
        console.error('Profile error:', error);
        res.status(500).json({ message: 'Server error loading your profile.' });
    }
});

// =====================================================================
// ATTENDANCE: CLOSING TIME + AUTO TIME-OUT (one shared place)
// =====================================================================
// TIMED IN ACCOUNTS NA NASA GYM PA WILL AUTOMATICALLY TIMED OUT
// FEATURES ARE STILL USABLE BEYOND THE CLOSING TIME
function closeTimeFor(dateStr, gym) {
    return (gym && gym.closeTime) || gymSettings.closeTime;
}

async function closeStaleVisits({ includeToday = false, memberId } = {}) {
    const gym = await Gym.findOne();
    const today = todayManila();

    // "YYYY-MM-DD" text sorts correctly, so $lt works on it.
    const days = [{ date: { $lt: today } }];
    if (includeToday && new Date() >= new Date(`${today}T${closeTimeFor(today, gym)}:00+08:00`)) {
        days.push({ date: today });
    }

    const filter = { timeOut: null, $or: days };
    if (memberId) filter.memberId = memberId;

    const openVisits = await Attendance.find(filter);
    for (const visit of openVisits) {
        const closingMoment = new Date(`${visit.date}T${closeTimeFor(visit.date, gym)}:00+08:00`);
        // If someone scanned in after closing time, never put the time out BEFORE the time in.
        visit.timeOut = closingMoment > visit.timeIn ? closingMoment : visit.timeIn;
        visit.autoClosed = true;
        await visit.save();
    }
}

// =====================================================================
// ADMIN DASHBOARD (display only)
// =====================================================================
app.get('/api/admin/dashboard', authRequired, adminOnly, async (req, res) => {
    try {
        await closeStaleVisits({ includeToday: true });   // so "Inside now" is never stale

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
            Member.find(expiringFilter).select('name membershipExpiry').sort({ membershipExpiry: 1 }),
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

// =====================================================================
// ATTENDANCE: MEMBER SHOWS A QR, ADMIN SCANS IT WITH THE WEBCAM
// =====================================================================

const COOLDOWN_MINUTES = 1;          // a member cannot scan again within this many minutes
const QR_LIFETIME_SECONDS = 120;     // a member's QR stops working after this long

// QR CODES IS MY SARILI SILANG OWN TOKEN, PARA DI MAGAMIT FOR LOG IN TOKEN,  VICE VERSA
// login token, and a login token can never pass as a QR.
const QR_SECRET = crypto.createHash('sha256')
    .update(process.env.JWT_SECRET + ':member-qr')
    .digest('hex');

// Does the time in / time out for one member.
async function recordAttendance(member) {
    const today = todayManila();
    const now = new Date();
    const cooldownMs = COOLDOWN_MINUTES * 60 * 1000;

    // Fix this member's forgotten visits from earlier days (NOT today's, see note in the chat)
    await closeStaleVisits({ memberId: member._id });

    const activeSession = await Attendance.findOne({
        memberId: member._id,
        date: today,
        timeOut: null
    });

    // ----- TIME OUT -----
    if (activeSession) {
        const elapsed = now - new Date(activeSession.timeIn);
        if (elapsed < cooldownMs) {
            const waitMins = Math.ceil((cooldownMs - elapsed) / 60000);
            return { status: 429, body: { message: `${member.name} just scanned. Wait ${waitMins} more minute(s).` } };
        }
        // (time out is allowed even if the membership expired meanwhile)
        activeSession.timeOut = now;
        await activeSession.save();
        return {
            status: 200,
            body: {
                action: 'timeOut',
                memberName: member.name,
                message: `Goodbye, ${member.name}! Timed out.`,
                date: today,
                timeOut: activeSession.timeOut
            }
        };
    }

    // ----- TIME IN -----
    const lastSession = await Attendance.findOne({
        memberId: member._id,
        date: today,
        timeOut: { $ne: null }
    }).sort({ timeIn: -1 });

    if (lastSession) {
        const elapsedSinceOut = now - new Date(lastSession.timeOut);
        if (elapsedSinceOut < cooldownMs) {
            const waitMins = Math.ceil((cooldownMs - elapsedSinceOut) / 60000);
            return { status: 429, body: { message: `${member.name} just timed out. Wait ${waitMins} more minute(s).` } };
        }
    }

    const membership = membershipStatus(member);
    if (membership.status === 'deactivated') {
        return { status: 403, body: { message: `${member.name}'s membership is deactivated. Please renew at the front desk.` } };
    }

    const newVisit = await Attendance.create({
        memberId: member._id,
        date: today,
        timeIn: now,
        timeOut: null
    });

    const body = {
        action: 'timeIn',
        memberName: member.name,
        message: `Welcome, ${member.name}! Timed in.`,
        date: today,
        timeIn: newVisit.timeIn
    };

    if (membership.status === 'grace') {
        const expiryText = dateText(member.membershipExpiry);
        body.warning = `Membership expired on ${expiryText}. Must renew by ${addDays(expiryText, gymSettings.graceDays)}.`;
    }

    return { status: 201, body };
}

// ---------- MEMBER: GET MY QR ----------
// (With adminOnly + the member check, nobody could ever get a QR.)
// The member app calls this every minute, so the QR on screen is always fresh.
app.get('/api/member/qr', authRequired, activeMemberOnly, async (req, res) => {
    try {
        if (req.user.role !== 'member') {
            return res.status(403).json({ message: 'Only members have a gym QR.' });
        }
        const token = jwt.sign(
            { id: req.user._id, typ: 'member-qr' },
            QR_SECRET,
            { expiresIn: QR_LIFETIME_SECONDS }
        );
        const qrImage = await QRCode.toDataURL(token, {
            width: 360,
            margin: 2,
            errorCorrectionLevel: 'M'
        });
        res.json({ qrImage, expiresIn: QR_LIFETIME_SECONDS });
    } catch (error) {
        console.error('Member QR error:', error);
        res.status(500).json({ message: 'Server error generating your QR code.' });
    }
});

// ---------- ADMIN: SCAN A MEMBER'S QR ----------
app.post('/api/admin/attendance/scan', authRequired, adminOnly, async (req, res) => {
    try {
        const qrCode = (req.body || {}).qrCode;
        if (typeof qrCode !== 'string' || !qrCode) {
            return res.status(400).json({ message: 'No QR code received.' });
        }

        let payload;
        try {
            payload = jwt.verify(qrCode, QR_SECRET);
        } catch (err) {
            const message = err.name === 'TokenExpiredError'
                ? 'This QR code has expired. Ask the member to reopen their app.'
                : 'Invalid QR code.';
            return res.status(400).json({ message });
        }

        if (payload.typ !== 'member-qr' || !mongoose.isValidObjectId(payload.id)) {
            return res.status(400).json({ message: 'Invalid QR code.' });
        }

        const member = await Member.findById(payload.id);
        if (!member || member.role !== 'member') {
            return res.status(404).json({ message: 'Member not found.' });
        }
        if (member.isActive === false) {
            return res.status(403).json({ message: `${member.name}'s account is deactivated.` });
        }

        const result = await recordAttendance(member);
        res.status(result.status).json(result.body);
    } catch (error) {
        console.error('Attendance scan error:', error);
        res.status(500).json({ message: 'Server error recording attendance.' });
    }
});

// =====================================================================
// ATTENDANCE PAGE (admin): list a day, fix or close a record
// =====================================================================

// ---------- ATTENDANCE: list one day ----------
app.get('/api/admin/attendance', authRequired, adminOnly, async (req, res) => {
    try {
        await closeStaleVisits({ includeToday: true });

        const date = req.query.date ? String(req.query.date) : todayManila();
        if (!parseDateOnly(date)) return res.status(400).json({ message: 'Invalid date.' });

        const filter = { date };

        // Visits only store memberId, so para ma search yung name is need yung matching name,
        // then ask for visits whose memberId is IN that list.
        const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
        if (search) {
            const safe = escapeRegex(search);
            const ids = await Member.distinct('_id', {
                role: 'member',
                $or: [{ name: new RegExp(safe, 'i') }, { email: new RegExp(safe, 'i') }]
            });
            filter.memberId = { $in: ids };
        }

        if (req.query.filter === 'inside') filter.timeOut = null;          // no timeOut = still inside
        if (req.query.filter === 'auto') filter.autoClosed = true;
        if (req.query.filter === 'edited') filter.editedByAdmin = true;

        // The three cards always describe the whole day, whatever the search or filter says.
        const [visits, insideNow, autoClosed, records] = await Promise.all([
            Attendance.countDocuments({ date }),
            Attendance.countDocuments({ date, timeOut: null }),
            Attendance.countDocuments({ date, autoClosed: true }),
            Attendance.find(filter).populate('memberId', 'name').sort({ timeIn: -1 })
        ]);

        res.json({
            date,
            stats: { visits, insideNow, autoClosed },
            rows: records.map(v => ({
                id: v._id,
                name: v.memberId ? v.memberId.name : '(unknown member)',
                timeIn: v.timeIn,
                timeOut: v.timeOut || null,
                minutes: v.timeOut ? Math.max(0, Math.round((v.timeOut - v.timeIn) / 60000)) : null,
                autoClosed: v.autoClosed === true,
                editedByAdmin: v.editedByAdmin === true,
                note: v.note || v.editReason || ''     // old records keep their reason as the note
            }))
        });
    } catch (error) {
        console.error('Attendance list error:', error);
        res.status(500).json({ message: 'Server error loading attendance.' });
    }
});

// ---------- ATTENDANCE: edit a record (time in, time out, note) ----------

const ATTENDANCE_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

app.put('/api/admin/attendance/:id', authRequired, adminOnly, async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid record id.' });

        const record = await Attendance.findById(req.params.id);
        if (!record) return res.status(404).json({ message: 'Record not found.' });

        const body = req.body || {};
        const now = new Date();
        const sameMinute = (a, b) => Math.floor(a.getTime() / 60000) === Math.floor(b.getTime() / 60000);

        // Turns "HH:mm" into a real moment on THE VISIT'S OWN DATE (+08:00 is Philippine time).
        // undefined = the box was left empty, null = the text is not a valid time.
        function momentFrom(value) {
            if (value === undefined || value === null || value === '') return undefined;
            if (typeof value !== 'string' || !ATTENDANCE_TIME.test(value)) return null;
            return new Date(record.date + 'T' + value + ':00+08:00');
        }

        const typedIn = momentFrom(body.timeIn);
        const typedOut = momentFrom(body.timeOut);
        if (typedIn === null) return res.status(400).json({ message: 'Enter a valid time in.' });
        if (typedOut === null) return res.status(400).json({ message: 'Enter a valid time out.' });

        // has no seconds: an untouched box must not count as an edit.
        const timeInChanged = typedIn !== undefined && !sameMinute(typedIn, record.timeIn);
        const timeOutChanged = typedOut !== undefined && !(record.timeOut && sameMinute(typedOut, record.timeOut));
        const timesChanged = timeInChanged || timeOutChanged;

        const oldNote = record.note || record.editReason || '';
        let note = oldNote;
        if (body.note !== undefined) {
            if (typeof body.note !== 'string') return res.status(400).json({ message: 'Invalid note.' });
            note = body.note.trim();
            if (note.length > 200) return res.status(400).json({ message: 'Note is too long (200 characters max).' });
        }

        if (!timesChanged && note === oldNote) return res.status(400).json({ message: 'No changes to save.' });
        if (timesChanged && !note) return res.status(400).json({ message: 'Add a note explaining the change.' });

        if (timesChanged) {
            const finalIn = timeInChanged ? typedIn : record.timeIn;
            const finalOut = timeOutChanged ? typedOut : record.timeOut;

            if (finalIn > now) return res.status(400).json({ message: 'Time in cannot be in the future.' });
            if (finalOut && finalOut > now) return res.status(400).json({ message: 'Time out cannot be in the future.' });
            if (finalOut && finalOut <= finalIn) return res.status(400).json({ message: 'Time out must be after time in.' });

            if (timeInChanged) record.timeIn = finalIn;
            if (timeOutChanged) {
                record.timeOut = finalOut;
                record.autoClosed = false;       // an admin has now checked how this visit ended
            }
            record.editedByAdmin = true;
            record.editedAt = now;
        }

        record.note = note;                      // a note alone is saved without marking the visit as "edited"
        await record.save();

        res.json({ message: 'Record updated.' });
    } catch (error) {
        console.error('Attendance edit error:', error);
        res.status(500).json({ message: 'Server error updating the record.' });
    }
});

// =====================================================================
// ROUTINE PLAN: one document per MEMBER per weekday (the admin builds each member's own plan)
// =====================================================================
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const ROUTINE_TYPES = ['Push', 'Pull', 'Legs', 'Whole body', 'Rest'];

// Reads ONE member's plan and always returns ALL seven days, in order.
// PAG WALA NALAGAY SA ISANG ARAW == SIYA AS REST DAY
async function loadWeekPlan(memberId) {
    const saved = await Routine.find({ memberId });
    const byDay = Object.fromEntries(saved.map(r => [r.dayOfWeek, r]));

    return DAYS.map(day => {
        const r = byDay[day];
        return {
            day,
            title: r ? r.title : 'Rest',
            exercises: r ? r.exercises.map(e => ({ name: e.name, sets: e.sets, reps: e.reps })) : []
        };
    });
}

// Today's weekday is PH BASED PADIN AND HINDI YUNG SERVER
function weekdayManila() {
    return new Date().toLocaleDateString('en-US', { weekday: 'long', timeZone: 'Asia/Manila' });
}
//find yung member name sa URL, if invalid ID or non existen yung member, returns null and request is error
// Admin accounts have no routines, the same way the members page leaves them out.
async function findMemberOrReply(req, res) {
    if (!mongoose.isValidObjectId(req.params.id)) {
        res.status(400).json({ message: 'Invalid member id.' });
        return null;
    }
    const member = await Member.findOne({ _id: req.params.id, role: 'member' }).select('name');
    if (!member) {
        res.status(404).json({ message: 'Member not found.' });
        return null;
    }
    return member;
}

// One member's whole week: always seven days, in order.
app.get('/api/admin/members/:id/routines', authRequired, adminOnly, async (req, res) => {
    try {
        const member = await findMemberOrReply(req, res);
        if (!member) return;

        const days = await loadWeekPlan(member._id);
        res.json({ member: { id: member._id, name: member.name }, days });
    } catch (error) {
        console.error('Routines list error:', error);
        res.status(500).json({ message: 'Server error loading the routine plan.' });
    }
});


// Replaces ONE day of ONE member's plan. The page sends the whole day (type + every exercise),
// so adding, editing and removing exercises are all the same request.
app.put('/api/admin/members/:id/routines/:day', authRequired, adminOnly, async (req, res) => {
    try {
        const member = await findMemberOrReply(req, res);
        if (!member) return;

        const day = req.params.day;
        if (!DAYS.includes(day)) return res.status(400).json({ message: 'Unknown day.' });

        const { title, exercises } = req.body || {};
        if (!ROUTINE_TYPES.includes(title)) return res.status(400).json({ message: 'Choose a valid type.' });

        const clean = [];
        if (title !== 'Rest') {                                  // rest days never have exercises
            if (!Array.isArray(exercises) || exercises.length === 0) {
                return res.status(400).json({ message: 'Add at least one exercise, or set the day to Rest.' });
            }
            if (exercises.length > 20) return res.status(400).json({ message: 'A day can have at most 20 exercises.' });

            for (const e of exercises) {
                const name = e && typeof e.name === 'string' ? e.name.trim() : '';
                const sets = Number(e && e.sets);
                const reps = Number(e && e.reps);
                if (!name || name.length > 60) {
                    return res.status(400).json({ message: 'Every exercise needs a name (60 characters max).' });
                }
                if (!Number.isInteger(sets) || sets < 1 || sets > 20) {
                    return res.status(400).json({ message: 'Sets must be a whole number from 1 to 20.' });
                }
                if (!Number.isInteger(reps) || reps < 1 || reps > 100) {
                    return res.status(400).json({ message: 'Reps must be a whole number from 1 to 100.' });
                }
                clean.push({ name, sets, reps });
            }
        }

        // upsert = update this member's document for that weekday, or create it the first time
        await Routine.updateOne(
            { memberId: member._id, dayOfWeek: day },
            { $set: { title, exercises: clean } },
            { upsert: true, runValidators: true }
        );

        res.json({ message: day + ' saved.', routine: { day, title, exercises: clean } });
    } catch (error) {
        console.error('Routine save error:', error);
        res.status(500).json({ message: 'Server error saving the day.' });
    }
});

// =====================================================================
// SETTINGS (admin): opening hours, grace days, my password
// =====================================================================
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;     // "HH:mm", 24-hour

// GET /api/admin/settings
app.get('/api/admin/settings', authRequired, adminOnly, async (req, res) => {
    try {
        await loadSettings();
        res.json({ settings: gymSettings });
    } catch (error) {
        console.error('Settings load error:', error);
        res.status(500).json({ message: 'Server error loading the settings.' });
    }
});


// The body may hold any of: openTime, closeTime, graceDays. Only the fields that are sent are changed,
// so each card on the Settings page can save on its own.
app.put('/api/admin/settings', authRequired, adminOnly, async (req, res) => {
    try {
        const body = req.body || {};
        const changes = {};

        if ('openTime' in body) {
            if (typeof body.openTime !== 'string' || !TIME_PATTERN.test(body.openTime)) {
                return res.status(400).json({ message: 'Enter a valid opening time.' });
            }
            changes.openTime = body.openTime;
        }
        if ('closeTime' in body) {
            if (typeof body.closeTime !== 'string' || !TIME_PATTERN.test(body.closeTime)) {
                return res.status(400).json({ message: 'Enter a valid closing time.' });
            }
            changes.closeTime = body.closeTime;
        }
        if ('graceDays' in body) {
            const raw = String(body.graceDays ?? '').trim();     // '' must NOT become 0
            const days = Number(raw);
            if (raw === '' || !Number.isInteger(days) || days < 0 || days > 30) {
                return res.status(400).json({ message: 'Grace days must be a whole number from 0 to 30.' });
            }
            changes.graceDays = days;
        }
        if (Object.keys(changes).length === 0) {
            return res.status(400).json({ message: 'Nothing to save.' });
        }

        // Opening must come before closing, judged on the values that will be in effect AFTER this save.
        // "HH:mm" text sorts correctly, so a plain comparison works.
        await loadSettings();
        const open = changes.openTime || gymSettings.openTime;
        const close = changes.closeTime || gymSettings.closeTime;
        if (open >= close) {
            return res.status(400).json({ message: 'Opening time must be earlier than closing time.' });
        }

        // There is only one gym document: update it, or create it the first time.
        await Gym.updateOne({}, { $set: changes }, { upsert: true, runValidators: true, setDefaultsOnInsert: true });
        await loadSettings();

        res.json({ message: 'Saved.', settings: gymSettings });
    } catch (error) {
        console.error('Settings save error:', error);
        res.status(500).json({ message: 'Server error saving the settings.' });
    }
});

// The admin changes their OWN password. A wrong current password answers 400, 
// as "your session ended" and would log the admin out for a simple typing mistake.
app.put('/api/admin/password', authRequired, adminOnly, async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body || {};

        if (typeof currentPassword !== 'string' || !currentPassword) {
            return res.status(400).json({ message: 'Enter your current password.' });
        }
        if (!validPassword(newPassword)) {
            return res.status(400).json({ message: 'The new password must be 8 to 72 characters.' });
        }

        const isMatch = await bcrypt.compare(currentPassword, req.user.passwordHash);
        if (!isMatch) return res.status(400).json({ message: 'Your current password is not correct.' });

        if (newPassword === currentPassword) {
            return res.status(400).json({ message: 'The new password must be different from the current one.' });
        }

        req.user.passwordHash = await bcrypt.hash(newPassword, 10);
        req.user.mustChangePassword = false;
        await req.user.save();

        res.json({ message: 'Password changed.' });
    } catch (error) {
        console.error('Admin password error:', error);
        res.status(500).json({ message: 'Server error changing the password.' });
    }
});

// =====================================================================
// MEMBER SIDE: the routine a member follows today & whole week
// =====================================================================
// Read-only. Returns the logged-in person's OWN routine for today (the one the admin built for them).
app.get('/api/member/routine/today', authRequired, activeMemberOnly, async (req, res) => {
    try {
        const day = weekdayManila();
        const plan = await loadWeekPlan(req.user._id);
        const today = plan.find(d => d.day === day);
        res.json({ day, title: today.title, exercises: today.exercises });
    } catch (error) {
        console.error('Today routine error:', error);
        res.status(500).json({ message: 'Server error loading today\'s routine.' });
    }
});


// Read-only. The logged-in member's OWN whole week (7 days), built by the admin. Used by the calendar.
app.get('/api/member/routine', authRequired, activeMemberOnly, async (req, res) => {
    try {
        if (req.user.role !== 'member') {
            return res.status(403).json({ message: 'Members only.' });
        }
        const days = await loadWeekPlan(req.user._id);
        res.json({ days });
    } catch (error) {
        console.error('Member routine error:', error);
        res.status(500).json({ message: 'Server error loading routine plan.' });
    }
});

// SERVER: MEMBER ATTENDANCE ROUTE (History and yung HeatMap)

app.get('/api/me/attendance', authRequired, activeMemberOnly, attendanceLimit, async (req, res) => {
    try {
        if (req.user.role !== 'member') {
            return res.status(403).json({ message: 'Members Only' });
        }
        await closeStaleVisits({ includeToday: true, memberId: req.user._id });

        const today = todayManila();

        // ACCEPTS ONLY YUNG MGA INPUT OF MONTH LIKE THIS "2026-11"
        const asked = req.query.month;
        const month = typeof asked === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked)
            ? asked
            : today.slice(0, 7);

        const monthStart = month + '-01';
        const nextMonthStart = addMonths(monthStart, 1);

        const visits = await Attendance.find({
            memberId: req.user._id,
            date: { $gte: monthStart, $lt: nextMonthStart }
        }).sort({ date: -1, timeIn: -1 });
        // Visits per day for the last 90 days: this feeds the heat map.

        const perDay = await Attendance.aggregate([
            { $match: { memberId: req.user._id, date: { $gte: addDays(today, -89), $lte: today } } },
            { $group: { _id: '$date', count: { $sum: 1 } } }
        ]);

        const todayVisit = await Attendance.findOne({ memberId: req.user._id, date: today }).sort({ timeIn: -1 });
        const lastVisit = await Attendance.findOne({ memberId: req.user._id }).sort({ timeIn: -1 });

        res.json({
            today,
            month,
            visits: visits.map(v => ({
                id: v._id,
                date: v.date,
                timeIn: v.timeIn,
                timeOut: v.timeOut || null,
                autoClosed: v.autoClosed === true
            })),
            heatmap: Object.fromEntries(perDay.map(d => [d._id, d.count])),   // { "2026-11-28": 1, ... }
            todayVisit: todayVisit ? { timeIn: todayVisit.timeIn, timeOut: todayVisit.timeOut || null } : null,
            lastVisit: lastVisit ? { date: lastVisit.date, timeIn: lastVisit.timeIn } : null
        });
    } catch (error) {
        console.error('My Attendance Error:', error);
        res.status(500).json({ message: 'Server error loading your attendance.' });
    }
});

// SERVER: CLOSING REMINDER ROUTE (NOTIF PARA PAG MAG SASARA NA)
app.get('/api/member/closing', authRequired, activeMemberOnly, (req, res) => {
    try {
        const today = todayManila();
        const closeTime = closeTimeFor(today);                              // "HH:mm", Philippine time
        const closingMoment = new Date(`${today}T${closeTime}:00+08:00`);
        const minutesUntilClose = Math.ceil((closingMoment - new Date()) / 60000);

        res.json({ closeTime, minutesUntilClose });
    } catch (error) {
        console.error('Closing time error:', error);
        res.status(500).json({ message: 'Server error loading the closing time.' });
    }
});

// =====================================================================
// CALORIES & BMI HELPERS + MEMBER-SCOPED ROUTES
// =====================================================================
function getBmiCategory(bmi) {
    if (bmi < 18.5) return 'Under';
    if (bmi < 25) return 'Normal';
    if (bmi < 30) return 'Over';
    return 'Obese';
}

function serializeFoodLog(doc) {
    const servingsCount = Number(doc.servingsCount ?? 1);
    const kcalPerServing = Number(doc.kcalPerServing ?? doc.calories ?? 0);
    const totalKcal = Number.isFinite(Number(doc.totalKcal))
        ? Number(doc.totalKcal)
        : (Number.isFinite(Number(doc.calories)) ? Number(doc.calories) : Math.round(servingsCount * kcalPerServing));

    return {
        id: String(doc._id),
        foodName: doc.foodName,
        servingsCount,
        servingLabel: doc.servingLabel || (servingsCount === 1 ? '1 serving' : `${servingsCount} servings`),
        kcalPerServing,
        totalKcal,
        date: doc.date
    };
}

function serializeBmiLog(doc) {
    return {
        id: String(doc._id),
        date: doc.date,
        height: Number(doc.heightCm ?? doc.height ?? 0),
        weight: Number(doc.weightKg ?? doc.weight ?? 0),
        bmi: Number(doc.bmi),
        category: doc.category || getBmiCategory(Number(doc.bmi))
    };
}

// ---------- CALORIES (MEMBER-SCOPED) ----------
app.get('/api/me/calories/today', authRequired, activeMemberOnly, async (req, res) => {
    try {
        if (req.user.role !== 'member') {
            return res.status(403).json({ message: 'Members only.' });
        }

        const askedDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
        const date = parseDateOnly(askedDate) ? askedDate : todayManila();

        const logs = await FoodLog.find({
            memberId: req.user._id,
            date
        }).sort({ createdAt: 1, _id: 1 });

        const items = logs.map(serializeFoodLog);
        const totalKcal = items.reduce((sum, item) => sum + item.totalKcal, 0);

        res.json({ date, items, totalKcal });
    } catch (error) {
        console.error('Load today calories error:', error);
        res.status(500).json({ message: 'Server error loading today\'s calories.' });
    }
});
app.post('/api/me/calories', authRequired, activeMemberOnly, async (req, res) => {
    try {
        if (req.user.role !== 'member') {
            return res.status(403).json({ message: 'Members only.' });
        }

        const body = req.body || {};
        const foodName = typeof body.foodName === 'string' ? body.foodName.trim() : '';
        const servingsCount = Number(body.servingsCount ?? body.servings ?? 1);
        const kcalPerServing = Number(body.kcalPerServing ?? body.kcal ?? body.calories ?? 0);
        const rawDate = typeof body.date === 'string' ? body.date.trim() : '';
        const date = parseDateOnly(rawDate) ? rawDate : todayManila();

        if (!foodName || foodName.length > 100) {
            return res.status(400).json({ message: 'Food name is required (max 100 characters).' });
        }
        if (!Number.isFinite(servingsCount) || servingsCount <= 0 || servingsCount > 100) {
            return res.status(400).json({ message: 'Servings must be greater than 0.' });
        }
        if (!Number.isFinite(kcalPerServing) || kcalPerServing <= 0 || kcalPerServing > 20000) {
            return res.status(400).json({ message: 'Calories per serving must be greater than 0.' });
        }

        const servingLabel = typeof body.servingLabel === 'string' && body.servingLabel.trim()
            ? body.servingLabel.trim().slice(0, 30)
            : (servingsCount === 1 ? '1 serving' : `${servingsCount} servings`);

        const totalKcal = Math.round(servingsCount * kcalPerServing);

        if (Food) {
            await Food.updateOne(
                { memberId: req.user._id, name: foodName },
                { $set: { memberId: req.user._id, name: foodName, kcalPerServing, servingLabel } },
                { upsert: true }
            ).catch(() => {});
        }

        const created = await FoodLog.create({
            memberId: req.user._id,
            foodName,
            calories: totalKcal,
            servingsCount,
            servingLabel,
            kcalPerServing,
            totalKcal,
            date
        });

        res.status(201).json({ item: serializeFoodLog(created) });
    } catch (error) {
        console.error('Save food log error:', error);
        res.status(500).json({ message: 'Server error saving food log.' });
    }
});

app.delete('/api/me/calories/:id', authRequired, activeMemberOnly, async (req, res) => {
    try {
        if (req.user.role !== 'member') {
            return res.status(403).json({ message: 'Members only.' });
        }
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid food log id.' });
        }

        const deleted = await FoodLog.findOneAndDelete({
            _id: req.params.id,
            memberId: req.user._id
        });

        if (!deleted) {
            return res.status(404).json({ message: 'Food log not found.' });
        }

        res.json({ deletedId: String(deleted._id) });
    } catch (error) {
        console.error('Delete calorie log error:', error);
        res.status(500).json({ message: 'Server error deleting food log.' });
    }
});

// ---------- BMI (MEMBER-SCOPED) ----------
app.get('/api/me/bmi', authRequired, activeMemberOnly, async (req, res) => {
    try {
        if (req.user.role !== 'member') {
            return res.status(403).json({ message: 'Members only.' });
        }

        const logs = await BmiLog.find({ memberId: req.user._id })
            .sort({ date: -1, createdAt: -1, _id: -1 })
            .limit(30);

        res.json({ entries: logs.map(serializeBmiLog) });
    } catch (error) {
        console.error('Load BMI history error:', error);
        res.status(500).json({ message: 'Server error loading BMI history.' });
    }
});

app.post('/api/me/bmi', authRequired, activeMemberOnly, async (req, res) => {
    try {
        if (req.user.role !== 'member') {
            return res.status(403).json({ message: 'Members only.' });
        }

        const body = req.body || {};
        const heightCm = Number(body.heightCm ?? body.height);
        const weightKg = Number(body.weightKg ?? body.weight);
        const rawDate = typeof body.date === 'string' ? body.date.trim() : '';
        const date = parseDateOnly(rawDate) ? rawDate : todayManila();

        if (!Number.isFinite(heightCm) || heightCm < 30 || heightCm > 300) {
            return res.status(400).json({ message: 'Height must be between 30 and 300 cm.' });
        }
        if (!Number.isFinite(weightKg) || weightKg < 1 || weightKg > 500) {
            return res.status(400).json({ message: 'Weight must be between 1 and 500 kg.' });
        }

        const heightMeters = heightCm / 100;
        const bmi = Number((weightKg / (heightMeters * heightMeters)).toFixed(1));
        const category = getBmiCategory(bmi);

        const created = await BmiLog.create({
            memberId: req.user._id,
            heightCm,
            weightKg,
            bmi,
            category,
            date
        });

        await Member.updateOne(
            { _id: req.user._id },
            { $set: { heightCm } }
        ).catch(() => {});

        res.status(201).json({ entry: serializeBmiLog(created) });
    } catch (error) {
        console.error('Save BMI error:', error);
        res.status(500).json({ message: 'Server error saving BMI record.' });
    }
});
// MEMBER SELF SERVICE CH*ANGE PASSWORD, EMAIL AND PHOTO
app.put('/api/me/password', authRequired, async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body || {};

        if (typeof currentPassword !== 'string' || !currentPassword) {
            return res.status(400).json({ message: 'Enter your current password.' });
        }
        if (!validPassword(newPassword)) {
            return res.status(400).json({ message: 'The new password must be 8 to 72 characters.' });
        }

        const isMatch = await bcrypt.compare(currentPassword, req.user.passwordHash);
        if (!isMatch) return res.status(400).json({ message: 'Your current password is not correct.' });

        if (newPassword === currentPassword) {
            return res.status(400).json({ message: 'The new password must be different from the current one.' });
        }

        req.user.passwordHash = await bcrypt.hash(newPassword, 10);
        req.user.mustChangePassword = false;      // they chose their own password, so the "temporary" flag is done
        await req.user.save();

        res.json({ message: 'Password changed.' });
    } catch (error) {
        console.error('Member password error:', error);
        res.status(500).json({ message: 'Server error changing the password.' });
    }
});

// The current password is asked again, so somebody who borrows an unlocked phone cannot take over the account.
app.put('/api/me/email', authRequired, async (req, res) => {
    try {
        const body = req.body || {};
        const newEmail = cleanEmail(body.newEmail);

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
            return res.status(400).json({ message: 'Enter a valid email address.' });
        }
        if (typeof body.currentPassword !== 'string' || !body.currentPassword) {
            return res.status(400).json({ message: 'Enter your current password.' });
        }

        const isMatch = await bcrypt.compare(body.currentPassword, req.user.passwordHash);
        if (!isMatch) return res.status(400).json({ message: 'Your current password is not correct.' });

        if (newEmail === req.user.email) {
            return res.status(400).json({ message: 'That is already your email.' });
        }
        if (await Member.findOne({ email: newEmail })) {
            return res.status(400).json({ message: 'Email is already registered.' });
        }

        req.user.email = newEmail;
        await req.user.save();

        res.json({ message: 'Email changed.', email: newEmail });
    } catch (error) {
        if (error.code === 11000) return res.status(400).json({ message: 'Email is already registered.' });
        console.error('Member email error:', error);
        res.status(500).json({ message: 'Server error changing the email.' });
    }
});

const PHOTO_PATTERN = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
const MAX_PHOTO_CHARS = 90000;

app.put('/api/me/photo', authRequired, async (req, res) => {
    try {
        const photo = (req.body || {}).photo;

        if (typeof photo !== 'string' || photo.length > MAX_PHOTO_CHARS) {
            return res.status(400).json({ message: 'That photo is too large. Please choose a smaller picture.' });
        }
        if (!PHOTO_PATTERN.test(photo)) {
            return res.status(400).json({ message: 'Please choose a valid image.' });
        }

        req.user.photoUrl = photo;
        await req.user.save();

        res.json({ message: 'Photo updated.', photoUrl: photo });
    } catch (error) {
        console.error('Member photo error:', error);
        res.status(500).json({ message: 'Server error saving the photo.' });
    }
});

// =====================================================================
// START: connect to the database first, and only then start listening.
// IPANG HULI NYO LAGI TO PLS, END OF CODE TO
// =====================================================================
const PORT = process.env.PORT || 3000;

mongoose.connect(process.env.MONGO_URI)
    .then(async () => {
        console.log('✅ Connected to MongoDB Atlas!');

         
        try {
            await Routine.syncIndexes();
            await Gym.syncIndexes();     // drops the old unique index on qrToken, which no longer exists in the model
        } catch (error) {
            console.warn('Could not sync the indexes:', error.message);
        }

        // Load the saved gym settings (grace days, closing time...) before the first request arrives.
        try {
            await loadSettings();
        } catch (error) {
            console.warn('Could not load the settings, using the defaults:', error.message);
        }

        app.listen(PORT, () => {
            console.log(`🚀 Server is running on http://localhost:${PORT}`);
        });
    })
    .catch(err => {
        console.error('❌ Database connection error:', err.message);
        process.exit(1);
    });