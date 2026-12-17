const mongoose = require("mongoose");

const connectDB = async ()=>{
    try{
        const conn = await mongoose.connect(process.env.MONGO_URL);
        console.log('Mongo db Connected SuccessFully !');
    }
    catch(error){
        console.log("MongoDb Connection faild", error.message);
        process.exit(1);
    }
}

module.exports = connectDB;