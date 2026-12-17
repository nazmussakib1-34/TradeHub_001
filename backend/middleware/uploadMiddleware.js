const multer = require("multer");

const storage = multer.memoryStorage();


const fileFilter = (req, file, cb)=>{
    const allowType = [
        "image/jpeg",
        "image/png",
        "image/webp"
    ];

    if(allowType.includes(file.mimetype)){
        cb(null, true);
    }else{
        cb(new Error("Only JPEG, PNG and WEBP image are allowed"), false);
    }
};



const upload = multer({
    storage,
    fileFilter,
    limits:{
        fileSize:5 * 1024 * 1024,
        files: 5,
    },
});

module.exports = upload;
