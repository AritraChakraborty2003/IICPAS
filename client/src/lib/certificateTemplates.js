const CERTIFICATE_IMAGES = {
  course: "/course-completion-certificate.jpg",
  "cca-level-1": "/cca-level-1-certificate.jpg",
  "cca-level-2": "/cca-level-2-certificate.jpg",
  "cca-level-1-and-2": "/cca-level-1-and-2-certificate.jpg",
};

export function getCertificateType(title = "") {
  const normalized = String(title).toLowerCase();
  const isCca = /\bcca\b|certified corporate accountant/.test(normalized);
  if (!isCca) return "course";

  const hasLevelOne =
    /\blevel[\s-]*(?:1|i|one)\b|\bl[\s-]*1\b/.test(normalized);
  const hasLevelTwo =
    /\blevel[\s-]*(?:2|ii|two)\b|\bl[\s-]*2\b/.test(normalized) ||
    (hasLevelOne &&
      /(?:&|and)\s*(?:(?:level[\s-]*)?(?:2|ii|two)|l[\s-]*2)\b/.test(
        normalized,
      ));

  if (hasLevelOne && hasLevelTwo) return "cca-level-1-and-2";
  if (hasLevelOne) return "cca-level-1";
  if (hasLevelTwo) return "cca-level-2";
  return "course";
}

export function getGroupCertificateType(groupPackage, enrolledCourses = []) {
  const packageType = getCertificateType(groupPackage?.groupName);
  if (packageType === "cca-level-1-and-2") return packageType;

  const getCourse = (entry) => {
    if (entry && typeof entry === "object") {
      if (entry.course && typeof entry.course === "object") return entry.course;
      if (entry.data?.course && typeof entry.data.course === "object") {
        return entry.data.course;
      }
      return entry;
    }
    return enrolledCourses
      .map((course) => course?.course || course?.data?.course || course)
      .find((course) => String(course?._id) === String(entry));
  };
  const types = (groupPackage?.courseIds || [])
    .map(getCourse)
    .filter(Boolean)
    .map((course) => getCertificateType(course.title));

  if (types.includes("cca-level-1") && types.includes("cca-level-2")) {
    return "cca-level-1-and-2";
  }
  if (types.length === 1 && types[0] !== "course") return types[0];
  return "course";
}

export function getCertificateImage(course, type = getCertificateType(course?.title)) {
  return course?.certificateImage || CERTIFICATE_IMAGES[type] || CERTIFICATE_IMAGES.course;
}

export function getCertificateNamePosition(type) {
  if (type === "cca-level-1") return { x: 0.415, y: 0.432 };
  if (type === "cca-level-2" || type === "cca-level-1-and-2") {
    return { x: 0.402, y: 0.486 };
  }
  return { x: 0.5, y: 0.469 };
}
