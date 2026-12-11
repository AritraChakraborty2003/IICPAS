"use client";

import { useState, useEffect, useCallback } from "react";
import axios from "axios";
import {
  FaDownload,
  FaEye,
  FaLock,
  FaCertificate,
  FaCheckCircle,
} from "react-icons/fa";
import { toast } from "react-hot-toast";
import { motion } from "framer-motion";
import { drawVerificationQr } from "@/lib/certificateQr";
import {
  getCertificateImage,
  getCertificateNamePosition,
  getCertificateType,
  getGroupCertificateType,
} from "@/lib/certificateTemplates";

const extractCourseList = (payload) => {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.courses)) return payload.courses;
  if (Array.isArray(payload?.data?.courses)) return payload.data.courses;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
};

const extractCourseRecord = (payload) => {
  if (!payload || typeof payload !== "object") return null;
  if (payload.course && typeof payload.course === "object") return payload.course;
  if (payload.data?.course && typeof payload.data.course === "object") {
    return payload.data.course;
  }
  if (payload.data && typeof payload.data === "object" && !Array.isArray(payload.data)) {
    return payload.data;
  }
  return payload;
};

// ---- Course certificate text on the 1755 x 1241 course artwork ----------
// One function draws the student name and course for BOTH the on-screen
// preview and the downloaded PDF, so the two always match.
const CERT_W = 1755;
const BLANK_X = 826; // the short blank line after "Successfully completed the course of"
const BLANK_W = 268;

const toDisplayName = (name) => {
  const n = String(name || "Student Name").replace(/\s+/g, " ").trim();
  // Title-case names typed in ALL CAPS or all lower case; keep mixed case as typed
  return n === n.toUpperCase() || n === n.toLowerCase()
    ? n.toLowerCase().replace(/(^|[\s.'-])([a-z])/g, (m, a, b) => a + b.toUpperCase())
    : n;
};

const shortCourseTitle = (t) =>
  String(t || "")
    .replace(/\s+(certification\s+)?(course|programme|program)$/i, "")
    .replace(/\s+and\s+/gi, " & ")
    .trim();

const fitFontSize = (ctx, text, font, maxWidth, start, min) => {
  for (let size = start; size >= min; size -= 1) {
    ctx.font = font(size);
    if (ctx.measureText(text).width <= maxWidth) return size;
  }
  return 0;
};

// Category, course level and exam levels are shown on the verify page, not printed here,
// to keep the certificate clean. (`details` is accepted for future use.)
// eslint-disable-next-line no-unused-vars
export function drawCourseCertificateText(ctx, studentName, courseTitle, details = {}) {
  const name = toDisplayName(studentName);
  const course = String(courseTitle || "Certified Course").replace(/\s+/g, " ").trim();
  ctx.save();
  ctx.textBaseline = "alphabetic";

  // Issuer: small gold line with short gold rules, between the heading and "This is to certify that"
  const issuer = "Issued by IICPA Private Limited";
  ctx.fillStyle = "#b07d1a";
  ctx.font = "italic 22px Georgia, serif";
  ctx.textAlign = "center";
  ctx.fillText(issuer, CERT_W / 2, 461);
  const half = ctx.measureText(issuer).width / 2;
  ctx.strokeStyle = "#c9a04a";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(CERT_W / 2 - half - 70, 454);
  ctx.lineTo(CERT_W / 2 - half - 14, 454);
  ctx.moveTo(CERT_W / 2 + half + 14, 454);
  ctx.lineTo(CERT_W / 2 + half + 70, 454);
  ctx.stroke();

  ctx.fillStyle = "#475569";
  ctx.font = "italic 28px Georgia, serif";
  ctx.fillText("This is to certify that", CERT_W / 2, 503);

  // Student name: large, elegant, sits on the gold line
  ctx.fillStyle = "#0b2a5b";
  const nameFont = (f) => `italic bold ${f}px Georgia, "Times New Roman", serif`;
  ctx.font = nameFont(fitFontSize(ctx, name, nameFont, 620, 62, 34) || 34);
  ctx.fillText(name, CERT_W / 2, 586);

  // Course in the short blank: full title, else shortened, else a pointer to the line below
  const blankFont = (f) => `bold ${f}px Georgia, serif`;
  let blankText = course;
  let blankSize = fitFontSize(ctx, blankText, blankFont, BLANK_W, 24, 16);
  if (!blankSize) {
    blankText = shortCourseTitle(course);
    blankSize = fitFontSize(ctx, blankText, blankFont, BLANK_W, 24, 16);
  }
  if (!blankSize) {
    blankText = "the course named below";
    blankSize = fitFontSize(ctx, blankText, (f) => `italic ${f}px Georgia, serif`, BLANK_W, 22, 14) || 14;
    ctx.font = `italic ${blankSize}px Georgia, serif`;
  } else {
    ctx.font = blankFont(blankSize);
  }
  ctx.fillStyle = "#0b2a5b";
  ctx.textAlign = "left";
  ctx.fillText(blankText, BLANK_X, 640);

  // Course name in large type in the free band above the seal
  ctx.fillStyle = "#8a5a14";
  ctx.textAlign = "center";
  const heroFont = (f) => `bold ${f}px Georgia, "Times New Roman", serif`;
  ctx.font = heroFont(fitFontSize(ctx, course, heroFont, 1180, 46, 26) || 26);
  ctx.fillText(course, CERT_W / 2, 768);

  ctx.restore();
}

export default function CertificateTab({
  previewCourses = null,
  previewStudent = null,
  student: passedStudent = null,
  readOnly = false,
} = {}) {
  const [student, setStudent] = useState(passedStudent || previewStudent || null);
  const [courses, setCourses] = useState([]);
  const [groupPackages, setGroupPackages] = useState([]);
  const [groupPackageBookingIds, setGroupPackageBookingIds] = useState([]);
  const [isSuperStudent, setIsSuperStudent] = useState(false);
  const [loading, setLoading] = useState(true);
  const [progressMap, setProgressMap] = useState({});
  // Final Assessment rule: { [courseId]: { unlocked, source } }
  const [examMap, setExamMap] = useState({});
  const [selectedCertificate, setSelectedCertificate] = useState(null);

  const [signatures, setSignatures] = useState({
    lokeshSign: "",
    lokeshTitle: "LOKESH GUPTA",
    lokeshSubTitle: "FOUNDER & DIRECTOR",
    poonamSign: "",
    poonamTitle: "POONAM GUPTA",
    poonamSubTitle: "CO-FOUNDER & ACADEMIC HEAD",
  });

  const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";

  const fetchSignatures = useCallback(async () => {
    try {
      const res = await axios.get(`${API}/api/certificate-signatures`, {
        withCredentials: true,
      });
      if (res.data?.success && res.data?.settings) {
        setSignatures(res.data.settings);
      }
    } catch (err) {
      console.error("Error fetching signature settings:", err);
    }
  }, [API]);

  useEffect(() => {
    fetchSignatures();
  }, [fetchSignatures]);

  const getFullImageUrl = (pathUrl) => {
    if (!pathUrl) return "";
    if (pathUrl.startsWith("http") || pathUrl.startsWith("data:")) return pathUrl;
    return `${API}${pathUrl.startsWith("/") ? "" : "/"}${pathUrl}`;
  };

  const lokeshSignUrl = signatures.lokeshSign
    ? getFullImageUrl(signatures.lokeshSign)
    : "/lokesh-sign-default.png";
  const poonamSignUrl = signatures.poonamSign
    ? getFullImageUrl(signatures.poonamSign)
    : "/poonam-sign-default.png";

  useEffect(() => {
    if (previewStudent) {
      setStudent(previewStudent);
    } else if (passedStudent) {
      setStudent(passedStudent);
    }
  }, [previewStudent, passedStudent]);

  const fetchStudentAndCourses = useCallback(async () => {
    if (previewCourses) {
      setLoading(true);
      setCourses(previewCourses);
      if (previewStudent) {
        setStudent(previewStudent);
      }
      const newProgressMap = {};
      previewCourses.forEach((course) => {
        newProgressMap[course._id] = Number(course.completionPercent || 0);
      });
      setProgressMap(newProgressMap);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const studentRes = await axios.get(`${API}/api/v1/students/isstudent`, {
        withCredentials: true,
      });

      if (studentRes.data && studentRes.data.student) {
        const studentInfo = studentRes.data.student;
        setStudent((prev) => prev || studentInfo);
        const isSuper = Boolean(studentInfo.digitalHubAccessOverride);
        setIsSuperStudent(isSuper);

        const coursesRes = await axios.get(
          `${API}/api/courses/student-courses/${studentInfo._id}`,
          { withCredentials: true }
        );

        const enrolledCourses = extractCourseList(coursesRes.data);
        setCourses(enrolledCourses);

        const bookingRes = await axios.get(`${API}/api/v1/course-bookings/student`, {
          withCredentials: true,
        });
        const packageIds = [...new Set(
          (bookingRes.data?.bookings || [])
            .filter((booking) =>
              booking.itemType === "group_package" &&
              booking.groupPackageId &&
              booking.status !== "cancelled" &&
              booking.paymentStatus !== "failed",
            )
            .map((booking) => String(booking.groupPackageId)),
        )];
        setGroupPackageBookingIds(packageIds);

        const packages = await Promise.all(packageIds.map(async (packageId) => {
          try {
            const response = await axios.get(`${API}/api/group-pricing/${packageId}`, {
              withCredentials: true,
            });
            return response.data;
          } catch (error) {
            console.error(`Failed to load group package ${packageId}:`, error);
            return null;
          }
        }));
        const validPackages = packages.filter(Boolean);
        if (isSuper) {
          const allPackagesRes = await axios.get(`${API}/api/group-pricing`, {
            withCredentials: true,
          });
          const allPackages = Array.isArray(allPackagesRes.data) ? allPackagesRes.data : [];
          const knownIds = new Set(validPackages.map((pkg) => String(pkg._id)));
          setGroupPackages([
            ...validPackages,
            ...allPackages.filter((pkg) => !knownIds.has(String(pkg._id))),
          ]);
        } else {
          setGroupPackages(validPackages);
        }

        // Fetch progress for each course
        const progressPromises = enrolledCourses.map(async (course) => {
          const courseDetail = extractCourseRecord(course);
          const courseId = courseDetail?._id;
          if (!courseId) return null;

          try {
            const progressRes = await axios.get(
              `${API}/api/v1/students/${studentInfo._id}/digital-hub-progress/${courseId}`,
              { withCredentials: true }
            );
            return {
              courseId,
              progress: progressRes.data?.overallProgress || 0
            };
          } catch (err) {
            console.error(`Error fetching progress for course ${courseId}:`, err);
            return { courseId, progress: 0 };
          }
        });

        const results = await Promise.all(progressPromises);
        const newProgressMap = {};
        results.forEach((res) => {
          if (res) newProgressMap[res.courseId] = res.progress;
        });
        setProgressMap(newProgressMap);

        // Final Assessment status for every course the student might get a certificate for
        const examCourseIds = [...new Set([
          ...enrolledCourses.map((course) => extractCourseRecord(course)?._id),
          ...validPackages.flatMap((pkg) => (pkg.courseIds || []).map((c) => c?._id || c)),
        ].filter(Boolean).map(String))];
        if (examCourseIds.length) {
          try {
            const examRes = await axios.get(
              `${API}/api/certificates/unlock-status?courseIds=${examCourseIds.join(",")}`,
              { withCredentials: true }
            );
            setExamMap(examRes.data || {});
          } catch (err) {
            console.error("Error fetching Final Assessment status:", err);
            setExamMap({});
          }
        }
      }
    } catch (error) {
      console.error("Error fetching certificates data:", error);
      toast.error("Failed to load course information");
    } finally {
      setLoading(false);
    }
  }, [API, previewCourses, previewStudent]);

  useEffect(() => {
    fetchStudentAndCourses();
  }, [fetchStudentAndCourses]);

  // Cross-origin uploads (e.g. api.iicpa.in/uploads/...) are served straight off
  // disk by nginx in production and never get the app's CORS headers, so a
  // direct fetch()/crossOrigin Image() load fails and the canvas draw is
  // silently skipped. Routing through our own same-origin API route sidesteps
  // that: the browser only ever talks to its own origin, and the cross-origin
  // fetch happens server-side where CORS doesn't apply.
  const toCanvasSafeUrl = (src) => {
    if (!src || src.startsWith("data:")) return src;
    if (src.startsWith(window.location.origin)) return src;
    if (src.startsWith("/")) return src;
    return `/api/proxy-image?url=${encodeURIComponent(src)}`;
  };

  const loadImage = async (src) => {
    if (!src) return null;
    try {
      if (src.startsWith("data:")) {
        return new Promise((resolve) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = src;
        });
      }

      const safeUrl = toCanvasSafeUrl(src);
      let response = await fetch(safeUrl);
      if (!response.ok && safeUrl !== src) {
        response = await fetch(src, { mode: "cors" });
      }

      if (!response.ok) {
        console.warn("loadImage response not ok for:", src, response.status);
        return new Promise((resolve) => {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = src;
        });
      }

      const blob = await response.blob();
      if (!blob.type.startsWith("image/") && blob.type !== "") {
        console.warn("loadImage blob is not an image:", blob.type, "for:", src);
        return new Promise((resolve) => {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = src;
        });
      }

      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = reader.result;
        };
        reader.readAsDataURL(blob);
      });
    } catch (err) {
      console.error("Error loading image for canvas:", src, err);
      return new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
      });
    }
  };

  const generateCertificateCanvas = async (
    studentName,
    courseTitle,
    bgImageUrl,
    certificateRef,
    certificateType = "course",
    details = {},
  ) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1755;
    canvas.height = 1241;
    const ctx = canvas.getContext("2d");

    const targetUrl = bgImageUrl || getCertificateImage(null, certificateType);
    const resolvedUrl =
      targetUrl.startsWith("http") || targetUrl.startsWith("data:")
        ? targetUrl
        : `${window.location.origin}${targetUrl.startsWith("/") ? "" : "/"}${targetUrl}`;

    const [bgImg, lokeshImg, poonamImg] = await Promise.all([
      loadImage(resolvedUrl),
      lokeshSignUrl ? loadImage(lokeshSignUrl) : null,
      poonamSignUrl ? loadImage(poonamSignUrl) : null,
    ]);

    if (bgImg) {
      ctx.drawImage(bgImg, 0, 0, 1755, 1241);
    }

    const formattedName = (studentName || "STUDENT NAME").toUpperCase();
    if (certificateType === "course") {
      drawCourseCertificateText(ctx, studentName, courseTitle, details);
    } else {
      const position = getCertificateNamePosition(certificateType);
      ctx.fillStyle = "#8b5a16";
      let fontSize = 36;
      ctx.font = `bold ${fontSize}px Georgia, serif`;
      const maxWidth = certificateType === "cca-level-1" ? 205 : 184;
      while (ctx.measureText(formattedName).width > maxWidth && fontSize > 18) {
        fontSize -= 1;
        ctx.font = `bold ${fontSize}px Georgia, serif`;
      }
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(
        formattedName,
        position.x * canvas.width,
        position.y * canvas.height,
      );
    }

    // Draw Lokesh Sir Signature Image above LOKESH GUPTA line (x=420, y=810)
    if (lokeshImg) {
      ctx.drawImage(lokeshImg, 420 - 100, 810, 200, 90);
    }

    // Draw Poonam Mam Signature Image above POONAM GUPTA line (x=1335, y=810)
    if (poonamImg) {
      ctx.drawImage(poonamImg, 1335 - 100, 810, 200, 90);
    }

    if (!readOnly && !previewStudent && !previewCourses && certificateRef) {
      await drawVerificationQr(ctx, {
        ...certificateRef,
        studentName,
        courseTitle,
        certificateType,
      });
    }

    return canvas;
  };

  const handleDownloadPDF = async (
    courseTitle,
    customCertImage = null,
    certificateRef = null,
    certificateType = getCertificateType(courseTitle),
  ) => {
    const toastId = toast.loading("Generating certificate PDF...");
    try {
      const studentName = student?.name || previewStudent?.name || passedStudent?.name || "Student";
      const bgUrl = customCertImage || getCertificateImage(null, certificateType);
      const canvas = await generateCertificateCanvas(
        studentName,
        courseTitle,
        bgUrl,
        certificateRef,
        certificateType,
        certificateDetails(
          courses.map((entry) => extractCourseRecord(entry)).find((c) => String(c?._id) === String(certificateRef?.courseId)),
          certificateRef?.courseId,
        ),
      );

      const imgData = canvas.toDataURL("image/jpeg", 0.95);
      const { jsPDF } = await import("jspdf");
      const pdf = new jsPDF({
        orientation: "landscape",
        unit: "mm",
        format: "a4",
      });

      pdf.addImage(imgData, "JPEG", 0, 0, 297, 210);
      const safeStudent = studentName.replace(/[^a-zA-Z0-9]/g, "_");
      const safeCourse = courseTitle.replace(/[^a-zA-Z0-9]/g, "_");
      pdf.save(`Certificate_${safeStudent}_${safeCourse}.pdf`);
      toast.success("Certificate PDF downloaded!", { id: toastId });
    } catch (err) {
      console.error("Error generating certificate PDF:", err);
      toast.error(
        err && (err.status === 403 || err.status === 409) ? err.message : "Failed to generate PDF certificate",
        { id: toastId },
      );
    }
  };

  // Category, course level and Final Assessment level printed under the course name
  const certificateDetails = (course, courseId) => {
    const exam = courseId ? examMap[String(courseId)] : null;
    return {
      category: course?.category || "",
      courseLevel: course?.level || "",
      examLevel: exam && exam.levelName ? exam.levelName : "",
    };
  };

  // The certificate viewer shows the real drawing (same as the PDF), without the QR.
  const [previewUrl, setPreviewUrl] = useState(null);
  useEffect(() => {
    let cancelled = false;
    setPreviewUrl(null);
    if (!selectedCertificate || !selectedCertificate.isCompleted) return undefined;
    const type =
      selectedCertificate.certificateType || getCertificateType(selectedCertificate.course?.title);
    const name = student?.name || previewStudent?.name || passedStudent?.name || "Student Name";
    (async () => {
      try {
        const canvas = await generateCertificateCanvas(
          name,
          selectedCertificate.course?.title,
          selectedCertificate.certImage || getCertificateImage(selectedCertificate.course, type),
          null,
          type,
          certificateDetails(selectedCertificate.course, selectedCertificate.certificateRef?.courseId),
        );
        if (!cancelled) setPreviewUrl(canvas.toDataURL("image/jpeg", 0.9));
      } catch (err) {
        console.warn("Certificate preview could not be drawn:", err);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCertificate, student, lokeshSignUrl, poonamSignUrl, examMap]);

  if (loading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center text-white">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mb-4"></div>
        <p className="text-gray-400">Loading your achievements...</p>
      </div>
    );
  }

  const currentStudentName = student?.name || previewStudent?.name || passedStudent?.name || "";
  // Admin previews (readOnly / preview data) are not gated by the exam.
  const isExamPassed = (courseId) =>
    readOnly || Boolean(previewCourses) || Boolean(examMap[String(courseId)]?.unlocked);
  const completedGroupPackages = groupPackages.filter((pkg) =>
    groupPackageBookingIds.includes(String(pkg._id)) &&
    Array.isArray(pkg.courseIds) &&
    pkg.courseIds.length > 0 &&
    pkg.courseIds.every((course) => {
      const courseId = String(course?._id || course);
      return Number(progressMap[courseId] || 0) >= 100 && isExamPassed(courseId);
    }),
  );
  const groupedCourseIds = new Set(
    completedGroupPackages.flatMap((pkg) =>
      pkg.courseIds.map((course) => String(course?._id || course)),
    ),
  );
  const individualCourses = courses.filter((entry) => {
    const course = extractCourseRecord(entry);
    return !groupedCourseIds.has(String(course?._id || ""));
  });
  const selectedCertificateType = selectedCertificate
    ? selectedCertificate.certificateType ||
      getCertificateType(selectedCertificate.course?.title)
    : "course";

  return (
    <div className="min-h-[calc(100vh-80px)] px-6 py-8 bg-[#0f172a] text-white">
      <div className="max-w-7xl mx-auto">
        {!selectedCertificate ? (
          <>
            <header className="mb-10">
              <h1 className="text-3xl font-bold bg-gradient-to-r from-blue-400 to-emerald-400 bg-clip-text text-transparent">
                Your Certificates
              </h1>
              <p className="text-gray-400 mt-2">
                View and download certificates for your completed courses.
              </p>
            </header>

            {courses.length === 0 ? (
              <div className="text-center py-20 bg-[#1e293b] rounded-2xl border border-gray-800 shadow-xl">
                <FaCertificate className="text-6xl text-gray-700 mx-auto mb-4" />
                <h2 className="text-xl font-semibold mb-2">No Courses Enrolled</h2>
                <p className="text-gray-400 mb-8 max-w-md mx-auto">
                  Enroll in professional courses to start earning certificates and boosting your career.
                </p>
                <button
                  onClick={() => (window.location.href = "/student-dashboard")}
                  className="px-8 py-3 bg-blue-600 rounded-full font-semibold hover:bg-blue-700 transition-all hover:scale-105 active:scale-95 shadow-lg shadow-blue-900/20"
                >
                  Explore Courses
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-8">
                {individualCourses.map((cur) => {
                  const course = extractCourseRecord(cur);
                  const certificateType = getCertificateType(course.title);
                  const progress = progressMap[course._id] || Number(course.completionPercent || 0);
                  const examPassed = isExamPassed(course._id);
                  const needsExam = progress >= 100 && !examPassed && !readOnly;
                  const isCompleted = (progress >= 100 && examPassed) || readOnly;

                  return (
                    <motion.div
                      key={course._id}
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      whileHover={{ y: -5 }}
                      className="group relative flex flex-col bg-[#1e293b]/40 backdrop-blur-xl border border-white/10 rounded-3xl overflow-hidden hover:border-blue-500/50 hover:shadow-[0_20px_50px_-15px_rgba(59,130,246,0.2)] transition-all duration-500"
                    >
                      {/* Card Header Preview */}
                      <div 
                        className="relative aspect-[16/10] overflow-hidden cursor-pointer"
                        onClick={() => setSelectedCertificate({
                          course,
                          isCompleted,
                          progress,
                          certificateType,
                          certImage: getCertificateImage(course, certificateType),
                          certificateRef: { courseId: course._id },
                        })}
                      >
                        <img
                          src={getCertificateImage(course, certificateType)}
                          alt={course.title}
                          className={`w-full h-full object-cover transition-transform duration-700 group-hover:scale-110 ${
                            !isCompleted ? "blur-[2px] grayscale opacity-40 shrink-0" : "shrink-0"
                          }`}
                        />

                        {/* Name and Course Overlay on Card Thumbnail */}
                        <div className="absolute inset-0 pointer-events-none select-none">
                          {certificateType === "course" ? (
                            <>
                              <div
                                className="absolute w-full text-center text-slate-600 font-serif italic text-[4.5px] leading-none -translate-y-full"
                                style={{ top: "39.5%" }}
                              >
                                This is to certify that
                              </div>
                              <div
                                className="absolute w-full text-center font-serif italic font-bold text-[#0b2a5b] text-[9px] leading-none px-2 truncate -translate-y-full"
                                style={{ top: "47%" }}
                              >
                                {toDisplayName(currentStudentName)}
                              </div>
                              <div
                                className="absolute w-full text-center font-serif font-bold text-[#8a5a14] text-[6.5px] leading-none px-3 truncate -translate-y-full"
                                style={{ top: "62.5%" }}
                              >
                                {course.title}
                              </div>
                            </>
                          ) : (
                            <div
                              className="absolute text-center font-serif font-bold text-amber-900 uppercase text-[6.5px] leading-none px-2 truncate -translate-x-1/2 -translate-y-full"
                              style={{
                                top: `${getCertificateNamePosition(certificateType).y * 100}%`,
                                left: `${getCertificateNamePosition(certificateType).x * 100}%`,
                                maxWidth: certificateType === "cca-level-1" ? "12%" : "11%",
                              }}
                            >
                              {currentStudentName || "Student Name"}
                            </div>
                          )}

                          {/* Lokesh Sir Signature Image */}
                          {lokeshSignUrl && (
                            <div
                              className="absolute -translate-x-1/2 -translate-y-full pointer-events-none select-none"
                              style={{ top: "71.5%", left: "23.9%", width: "11%", height: "7%" }}
                            >
                              <img
                                src={lokeshSignUrl}
                                alt="Signature"
                                className="w-full h-full object-contain"
                              />
                            </div>
                          )}

                          {/* Poonam Mam Signature Image */}
                          {poonamSignUrl && (
                            <div
                              className="absolute -translate-x-1/2 -translate-y-full pointer-events-none select-none"
                              style={{ top: "71.5%", left: "76.1%", width: "11%", height: "7%" }}
                            >
                              <img
                                src={poonamSignUrl}
                                alt="Signature"
                                className="w-full h-full object-contain"
                              />
                            </div>
                          )}
                        </div>

                        <div className="absolute inset-0 bg-gradient-to-t from-[#111827] via-transparent to-transparent opacity-80" />
                        
                        {!isCompleted && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center p-4">
                            <div className="w-12 h-12 bg-black/60 backdrop-blur-xl rounded-full flex items-center justify-center border border-white/10 shadow-2xl mb-3">
                              <FaLock className="text-amber-500 text-xl" />
                            </div>
                            <div className="bg-amber-500/10 backdrop-blur-md px-3 py-1 rounded-full border border-amber-500/20">
                              <span className="text-amber-500 text-[10px] font-bold uppercase tracking-widest">
                                {needsExam ? "Pass Final Assessment" : "Locked Preview"}
                              </span>
                            </div>
                          </div>
                        )}

                        {isCompleted && (
                          <div className="absolute top-4 right-4 bg-emerald-500/20 backdrop-blur-md p-2 rounded-xl border border-emerald-500/20 shadow-xl">
                            <FaCheckCircle className="text-emerald-400 text-lg" />
                          </div>
                        )}
                        
                        {/* Progress Bar overlay at the bottom of the image area for incomplete */}
                        {!isCompleted && (
                          <div className="absolute bottom-0 left-0 right-0 p-4">
                            <div className="flex justify-between items-end mb-1.5 px-1">
                              <span className="text-[9px] font-bold text-gray-400 uppercase tracking-tight">Progress</span>
                              <span className="text-[10px] font-black text-amber-500">{progress}%</span>
                            </div>
                            <div className="w-full h-1 bg-white/5 rounded-full overflow-hidden border border-white/5">
                              <div 
                                className="h-full bg-gradient-to-r from-amber-600 to-amber-400 transition-all duration-1000" 
                                style={{ width: `${progress}%` }} 
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Card Body */}
                      <div className="p-5 flex flex-col flex-1 justify-between">
                        <div className="mb-4">
                          <h3 className="text-base font-bold text-gray-100 group-hover:text-blue-400 transition-colors line-clamp-2 leading-relaxed">
                            {course.title}
                          </h3>
                          {needsExam && (
                            <a
                              href={`/assessment/${course._id}`}
                              className="mt-3 inline-flex items-center gap-2 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-900 hover:bg-amber-400 transition-colors"
                            >
                              Take Final Assessment
                            </a>
                          )}
                        </div>
                        
                        <div className="flex items-center justify-between pt-4 border-t border-white/5">
                          <button
                            onClick={() => setSelectedCertificate({
                              course,
                              isCompleted,
                              progress,
                              certificateType,
                              certImage: getCertificateImage(course, certificateType),
                              certificateRef: { courseId: course._id },
                            })}
                            className="flex items-center gap-2 group/btn"
                          >
                            <div className="w-8 h-8 rounded-lg bg-blue-500/10 flex items-center justify-center text-blue-400 group-hover/btn:bg-blue-600 group-hover/btn:text-white transition-all shadow-lg shadow-blue-900/10">
                              <FaEye className="text-sm" />
                            </div>
                            <span className="text-xs font-bold text-gray-400 group-hover/btn:text-white transition-colors">View Certificate</span>
                          </button>

                          <button
                             onClick={(e) => {
                               e.stopPropagation();
                                if (isCompleted) {
                                  handleDownloadPDF(
                                    course.title,
                                    getCertificateImage(course, certificateType),
                                    { courseId: course._id },
                                    certificateType,
                                  );
                                }
                             }}
                             disabled={!isCompleted}
                             className={`w-8 h-8 rounded-lg flex items-center justify-center transition-all ${
                               isCompleted
                               ? "bg-white/5 text-gray-400 hover:bg-emerald-600 hover:text-white border border-white/10 hover:border-transparent"
                               : "bg-gray-800/30 text-gray-600 cursor-not-allowed opacity-30"
                             }`}
                             title={isCompleted ? "Download Certificate PDF" : needsExam ? "Pass the Final Assessment to download" : "Complete course to download"}
                          >
                            <FaDownload className="text-xs" />
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}

            {/* Group packages use their matching CCA design or the general course template. */}
            {groupPackages.length > 0 && (
              <div className="mt-12">
                <div className="mb-6">
                  <h2 className="text-2xl font-bold bg-gradient-to-r from-purple-400 to-pink-400 bg-clip-text text-transparent">
                    Group Package Certificates
                  </h2>
                  <p className="text-gray-400 mt-1 text-sm">
                    Complete every course in a purchased group package, and pass each course's Final Assessment, to unlock its certificate.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-8">
                  {groupPackages.map((pkg) => {
                    const certificateType = getGroupCertificateType(pkg, courses);
                    const certImage = getCertificateImage(null, certificateType);
                    const isPurchased = groupPackageBookingIds.includes(String(pkg._id));
                    const packageCourses = Array.isArray(pkg.courseIds) ? pkg.courseIds : [];
                    const completedCount = packageCourses.filter((course) =>
                      Number(progressMap[String(course?._id || course)] || 0) >= 100 &&
                      isExamPassed(course?._id || course),
                    ).length;
                    const groupProgress = packageCourses.length
                      ? Math.round((completedCount / packageCourses.length) * 100)
                      : 0;
                    const isCompleted = isPurchased && packageCourses.length > 0 &&
                      completedCount === packageCourses.length;

                    return (
                      <motion.div
                        key={pkg._id}
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        whileHover={{ y: -5 }}
                        className="group relative flex flex-col bg-[#1e293b]/40 backdrop-blur-xl border border-white/10 rounded-3xl overflow-hidden hover:border-blue-500/50 hover:shadow-[0_20px_50px_-15px_rgba(59,130,246,0.2)] transition-all duration-500"
                      >
                        {/* Card Header Preview */}
                        <div
                          className="relative aspect-[16/10] overflow-hidden cursor-pointer"
                          onClick={() =>
                            setSelectedCertificate({
                              course: { _id: pkg._id, title: pkg.groupName },
                              isCompleted,
                              progress: groupProgress,
                              certificateType,
                              certImage,
                              certificateRef: { groupPackageId: pkg._id },
                            })
                          }
                        >
                          <img
                            src={certImage}
                            alt={pkg.groupName}
                            className={`w-full h-full object-cover transition-transform duration-700 group-hover:scale-110 ${
                              isCompleted ? "" : "blur-[2px] grayscale opacity-40"
                            } shrink-0`}
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-[#111827] via-transparent to-transparent opacity-80" />

                          {!isCompleted ? (
                            <div className="absolute inset-0 flex flex-col items-center justify-center p-4">
                              <div className="w-12 h-12 bg-black/60 backdrop-blur-xl rounded-full flex items-center justify-center border border-white/10 shadow-2xl mb-3">
                                <FaLock className="text-amber-500 text-xl" />
                              </div>
                              <div className="bg-amber-500/10 backdrop-blur-md px-3 py-1 rounded-full border border-amber-500/20">
                                <span className="text-amber-500 text-[10px] font-bold uppercase tracking-widest">
                                  {isPurchased ? "Complete courses + Final Assessments" : "Group package required"}
                                </span>
                              </div>
                            </div>
                          ) : (
                            <div className="absolute top-4 right-4 bg-emerald-500/20 backdrop-blur-md p-2 rounded-xl border border-emerald-500/20 shadow-xl">
                              <FaCheckCircle className="text-emerald-400 text-lg" />
                            </div>
                          )}

                          <div className="absolute bottom-0 left-0 right-0 p-4">
                            <div className="flex justify-between items-end mb-1.5 px-1">
                              <span className="text-[9px] font-bold text-gray-400 uppercase tracking-tight">Progress</span>
                              <span className="text-[10px] font-black text-amber-500">{groupProgress}%</span>
                            </div>
                            <div className="w-full h-1 bg-white/5 rounded-full overflow-hidden border border-white/5">
                              <div 
                                className="h-full bg-gradient-to-r from-amber-600 to-amber-400 transition-all duration-1000" 
                                style={{ width: `${groupProgress}%` }}
                              />
                            </div>
                          </div>
                        </div>

                        {/* Card Body */}
                        <div className="p-5 flex flex-col flex-1 justify-between">
                          <div className="mb-4">
                            <h3 className="text-base font-bold text-gray-100 group-hover:text-blue-400 transition-colors line-clamp-2 leading-relaxed">
                              {pkg.groupName}
                            </h3>
                          </div>

                          <div className="flex items-center justify-between pt-4 border-t border-white/5">
                            <button
                              onClick={() =>
                                setSelectedCertificate({
                                  course: { _id: pkg._id, title: pkg.groupName },
                                  isCompleted,
                                  progress: groupProgress,
                                  certificateType,
                                  certImage,
                                  certificateRef: { groupPackageId: pkg._id },
                                })
                              }
                              className="flex items-center gap-2 group/btn"
                            >
                              <div className="w-8 h-8 rounded-lg bg-blue-500/10 flex items-center justify-center text-blue-400 group-hover/btn:bg-blue-600 group-hover/btn:text-white transition-all shadow-lg shadow-blue-900/10">
                                <FaEye className="text-sm" />
                              </div>
                              <span className="text-xs font-bold text-gray-400 group-hover/btn:text-white transition-colors">View Certificate</span>
                            </button>

                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isCompleted) {
                                  handleDownloadPDF(
                                    pkg.groupName,
                                    certImage,
                                    { groupPackageId: pkg._id },
                                    certificateType,
                                  );
                                }
                              }}
                              disabled={!isCompleted}
                              className={`w-8 h-8 rounded-lg flex items-center justify-center transition-all ${
                                isCompleted
                                  ? "bg-white/5 text-gray-400 hover:bg-emerald-600 hover:text-white border border-white/10 hover:border-transparent"
                                  : "bg-gray-800/30 text-gray-600 cursor-not-allowed opacity-30"
                              }`}
                              title={isCompleted ? "Download verified group certificate" : "Complete every course in the package to download"}
                            >
                              <FaDownload className="text-xs" />
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="relative w-full bg-[#1e293b] rounded-[2rem] border border-white/10 shadow-[0_0_100px_-20px_rgba(0,0,0,0.8)] overflow-hidden scale-in-95 group/modal animate-in fade-in zoom-in duration-300">
            {/* Action Bar */}
            <div className="flex items-center justify-between p-6 sm:px-10 border-b border-white/5">
              <div className="flex items-center gap-4">
                <button 
                  onClick={() => setSelectedCertificate(null)}
                  className="w-10 h-10 flex items-center justify-center rounded-xl bg-white/5 text-gray-400 hover:bg-white/10 hover:text-white transition-all"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M15 19l-7-7 7-7" /></svg>
                </button>
                <div>
                  <h2 className="text-xl font-bold text-white flex items-center gap-3">
                    <FaCertificate className="text-blue-400" />
                    {selectedCertificate.course.title}
                  </h2>
                </div>
              </div>
              
              <div className="flex items-center gap-3">
                <button
                  onClick={() => {
                    handleDownloadPDF(
                      selectedCertificate.course.title,
                      selectedCertificate.certImage,
                      selectedCertificate.certificateRef,
                      selectedCertificateType,
                    );
                  }}
                  disabled={!selectedCertificate.isCompleted && !readOnly}
                  className={`flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl font-bold text-sm transition-all shadow-lg active:scale-95 border ${
                    selectedCertificate.isCompleted || readOnly
                      ? "bg-blue-600 text-white hover:bg-blue-500 shadow-blue-900/40"
                      : "bg-gray-800/50 text-gray-500 border-white/5 cursor-not-allowed opacity-50"
                  }`}
                >
                  <FaDownload />
                  Download PDF
                </button>

                <button 
                  onClick={() => setSelectedCertificate(null)}
                  className="hidden sm:flex items-center justify-center gap-2 px-5 py-2.5 bg-white/10 text-white rounded-xl font-bold text-sm hover:bg-white/20 transition-all active:scale-95 border border-white/10"
                >
                  Close
                </button>
              </div>
            </div>

            {/* Viewer Body */}
            <div className="relative min-h-[500px] flex items-center justify-center bg-black/20 p-6 sm:p-10">
              <div className="max-w-4xl w-full">
                <div className="relative aspect-[1.414/1] rounded-2xl overflow-hidden bg-[#1e293b] shadow-2xl border border-white/5 transition-all duration-500">
                  <img
                    src={
                      previewUrl ||
                      selectedCertificate.certImage ||
                      getCertificateImage(selectedCertificate.course, selectedCertificateType)
                    }
                    alt="Full Certificate"
                    className={`w-full h-full object-contain transition-all duration-1000 ${
                      !selectedCertificate.isCompleted ? "blur-[3px] grayscale opacity-60 scale-105" : ""
                    }`}
                  />

                  {/* Certificate Text Overlay (only until the real drawing is ready) */}
                  <div className={`absolute inset-0 pointer-events-none select-none ${previewUrl ? "hidden" : ""}`}>
                    {selectedCertificateType === "course" ? (
                      <>
                        <div
                          className="absolute w-full text-center text-slate-600 font-serif italic text-[1.6%] leading-none -translate-y-full"
                          style={{ top: "39.5%" }}
                        >
                          This is to certify that
                        </div>
                        <div
                          className="absolute w-full text-center font-serif font-bold text-slate-900 tracking-wide uppercase text-[2.5%] leading-none drop-shadow-sm px-4 -translate-y-full"
                          style={{ top: "46.5%" }}
                        >
                          {currentStudentName || "Student Name"}
                        </div>
                        <div
                          className="absolute text-left font-sans font-bold text-slate-900 text-[1.2%] leading-none tracking-tight -translate-y-full"
                          style={{ top: "51.6%", left: "47.2%", maxWidth: "15%" }}
                        >
                          <span className="truncate block">
                            {selectedCertificate.course.title}
                          </span>
                        </div>
                      </>
                    ) : (
                      <div
                        className="absolute text-center font-serif font-bold text-amber-900 tracking-wide uppercase text-[2.5%] leading-none px-4 -translate-x-1/2 -translate-y-full"
                        style={{
                          top: `${getCertificateNamePosition(selectedCertificateType).y * 100}%`,
                          left: `${getCertificateNamePosition(selectedCertificateType).x * 100}%`,
                          maxWidth: selectedCertificateType === "cca-level-1" ? "12%" : "11%",
                        }}
                      >
                        {currentStudentName || "Student Name"}
                      </div>
                    )}

                    {/* Lokesh Sir Signature Image */}
                    {lokeshSignUrl && (
                      <div
                        className="absolute -translate-x-1/2 -translate-y-full pointer-events-none select-none"
                        style={{ top: "71.5%", left: "23.9%", width: "11%", height: "7%" }}
                      >
                        <img
                          src={lokeshSignUrl}
                          alt="Lokesh Sir Signature"
                          className="w-full h-full object-contain"
                        />
                      </div>
                    )}

                    {/* Poonam Mam Signature Image */}
                    {poonamSignUrl && (
                      <div
                        className="absolute -translate-x-1/2 -translate-y-full pointer-events-none select-none"
                        style={{ top: "71.5%", left: "76.1%", width: "11%", height: "7%" }}
                      >
                        <img
                          src={poonamSignUrl}
                          alt="Poonam Mam Signature"
                          className="w-full h-full object-contain"
                        />
                      </div>
                    )}
                  </div>
                  
                  {!selectedCertificate.isCompleted && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center text-white">
                      <div className="bg-[#1e293b]/90 backdrop-blur-xl p-8 rounded-[2.5rem] border border-white/10 shadow-3xl max-w-sm">
                        <FaLock className="text-4xl text-amber-500 mx-auto mb-6" />
                        {Number(selectedCertificate.progress) >= 100 ? (
                          <>
                            {/* Course finished: only the Final Assessment is left */}
                            <h3 className="text-2xl font-bold mb-3">Pass Final Assessment</h3>
                            <p className="text-gray-400 mb-4 leading-relaxed text-sm">
                              You have completed the course. Pass the Final Assessment to unlock your verified certificate for <span className="text-blue-400 block mt-1 font-semibold">{selectedCertificate.course.title}</span>
                            </p>
                            {selectedCertificate.course?._id && (
                              <a
                                href={`/assessment/${selectedCertificate.course._id}`}
                                className="mb-6 inline-block rounded-full bg-gradient-to-r from-emerald-600 to-green-500 px-6 py-2.5 text-sm font-bold text-white shadow hover:from-emerald-700 hover:to-green-600"
                              >
                                Take Final Assessment
                              </a>
                            )}
                          </>
                        ) : (
                          <>
                            <h3 className="text-2xl font-bold mb-3">Locked Preview</h3>
                            <p className="text-gray-400 mb-6 leading-relaxed text-sm">
                              Please complete full course to unlock the verified certificate for <span className="text-blue-400 block mt-1 font-semibold">{selectedCertificate.course.title}</span>.
                            </p>
                          </>
                        )}
                        <div className="bg-white/5 p-4 rounded-2xl border border-white/5">
                          <div className="flex justify-between text-[10px] font-bold uppercase tracking-widest text-gray-500 mb-2">
                            <span>Progress</span>
                            <span className="text-amber-500">{selectedCertificate.progress}%</span>
                          </div>
                          <div className="w-full h-1.5 bg-gray-800 rounded-full overflow-hidden">
                            <div className="h-full bg-gradient-to-r from-amber-600 to-amber-400" style={{ width: `${selectedCertificate.progress}%` }} />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
